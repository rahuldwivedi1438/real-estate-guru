import { Router } from 'express';
import { requestOtp, verifyOtp, createSession, buildUser, requireAuth } from '../lib/auth.js';
import { h, HttpError, audit, forbidden, companySettings, get, all, run } from '../lib/common.js';
import { inScope } from '../lib/rbac.js';

const r = Router();

r.post('/otp/request', h((req, res) => res.json(requestOtp(req.body || {}))));

r.post('/otp/verify', h((req, res) => {
  const out = verifyOtp(req, req.body || {});
  req.user = out.user;
  audit(req, 'login', out.user.type === 'platform' ? 'platform_user' : 'user', out.user.id, { channel: req.body.channel || 'mobile' });
  res.json(out);
}));

r.get('/me', requireAuth(), h((req, res) => res.json({ user: req.user })));

r.post('/logout', h((req, res) => {
  if (req.user?.sid) run('UPDATE sessions SET revoked = 1 WHERE id = ?', req.user.sid);
  if (req.user) audit(req, 'logout', 'session', null);
  res.json({ ok: true });
}));

/** Active sessions for the current user (Profile → Security). */
r.get('/sessions', requireAuth(), h((req, res) => {
  const rows = all('SELECT id, user_agent, ip, created_at, last_seen FROM sessions WHERE user_type = ? AND user_id = ? AND revoked = 0 AND impersonator_id IS NULL ORDER BY last_seen DESC',
    req.user.type, req.user.id);
  res.json(rows.map((s) => ({ ...s, current: s.id === req.user.sid })));
}));
r.post('/sessions/logout-others', requireAuth(), h((req, res) => {
  run('UPDATE sessions SET revoked = 1 WHERE user_type = ? AND user_id = ? AND id != ?', req.user.type, req.user.id, req.user.sid);
  audit(req, 'logout_other_devices', 'session', null);
  res.json({ ok: true });
}));

/** Admin views / force-logs-out an employee's devices. */
r.get('/sessions/user/:id', requireAuth('company'), h((req, res) => {
  if (!['admin', 'director'].includes(req.user.base)) throw forbidden();
  const u = get('SELECT id FROM users WHERE id = ? AND company_id = ?', req.params.id, req.user.company_id);
  if (!u) throw new HttpError(404, 'Employee not found');
  res.json(all("SELECT id, user_agent, ip, created_at, last_seen FROM sessions WHERE user_type='company' AND user_id = ? AND revoked = 0 ORDER BY last_seen DESC", u.id));
}));
r.post('/sessions/:sid/revoke', requireAuth('company'), h((req, res) => {
  if (!['admin', 'director'].includes(req.user.base)) throw forbidden();
  const s = get("SELECT * FROM sessions WHERE id = ? AND company_id = ?", req.params.sid, req.user.company_id);
  if (!s) throw new HttpError(404, 'Session not found');
  run('UPDATE sessions SET revoked = 1 WHERE id = ?', s.id);
  audit(req, 'force_logout', 'user', s.user_id);
  res.json({ ok: true });
}));

/** Impersonation (PRD §4): Admin, or Director if enabled in Settings → Security. */
r.post('/impersonate/:userId', requireAuth('company'), h((req, res) => {
  const me = req.user;
  if (me.impersonator) throw new HttpError(400, 'Exit the current view first');
  const allowed = me.base === 'admin' || (me.base === 'director' && companySettings(me.company_id).security?.directorImpersonation);
  if (!allowed) throw forbidden('Only Admin (or Directors, if enabled) can log in as an employee');
  const target = get('SELECT u.*, r.base FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? AND u.company_id = ? AND u.deleted_at IS NULL', req.params.userId, me.company_id);
  if (!target) throw new HttpError(404, 'Employee not found');
  if (target.id === me.id) throw new HttpError(400, 'You cannot impersonate yourself');
  if (target.status !== 'Active') throw new HttpError(400, 'Employee is deactivated');
  if (target.base === 'admin') throw forbidden('You cannot log in as another Admin');
  const { token, sid } = createSession(req, { userType: 'company', userId: target.id, companyId: me.company_id, impersonatorId: me.id });
  const user = buildUser(get('SELECT * FROM sessions WHERE id = ?', sid));
  audit(req, 'impersonate_start', 'user', target.id, { target: target.name });
  res.json({ token, user });
}));

r.post('/impersonate/exit', requireAuth('company'), h((req, res) => {
  const me = req.user;
  if (!me.impersonator) throw new HttpError(400, 'Not impersonating');
  run('UPDATE sessions SET revoked = 1 WHERE id = ?', me.sid);
  audit(req, 'impersonate_end', 'user', me.id);
  const { token, sid } = createSession(req, { userType: 'company', userId: me.impersonator.id, companyId: me.company_id });
  res.json({ token, user: buildUser(get('SELECT * FROM sessions WHERE id = ?', sid)) });
}));

export { inScope };
export default r;
