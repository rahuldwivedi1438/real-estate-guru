// Authentication: OTP login (PRD §4), JWT session tokens backed by a sessions table,
// inactivity timeout, forced logout, and Admin impersonation.
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { get, run, insert, json } from '../db.js';
import { permissionsFor, BASE_ROLES } from './rbac.js';
import { HttpError, companySettings, subscriptionState } from './common.js';

export const JWT_SECRET = process.env.JWT_SECRET || 'reg-dev-secret-change-me';
export const DEV_OTP = process.env.NODE_ENV !== 'production'; // dev: OTP is returned in the API response + printed in the server log

const OTP_TTL_MS = 5 * 60 * 1000;
const MAX_RESENDS = 3;
const MAX_FAILS = 5;
const LOCK_MS = 30 * 60 * 1000;
const PLATFORM_TIMEOUT_MIN = 30;

export function createSession(req, { userType, userId, companyId = null, impersonatorId = null }) {
  const sid = crypto.randomUUID();
  const now = Date.now();
  insert('sessions', {
    id: sid, user_type: userType, user_id: userId, company_id: companyId, impersonator_id: impersonatorId,
    user_agent: String(req.headers['user-agent'] || '').slice(0, 200), ip: req.ip, created_at: now, last_seen: now,
  });
  return { token: jwt.sign({ sid }, JWT_SECRET, { expiresIn: '30d' }), sid };
}

/** Load the full user object the rest of the app relies on. */
export function buildUser(session) {
  if (session.user_type === 'platform') {
    const u = get(`SELECT pu.*, pr.name AS role_name, pr.permissions AS role_perms FROM platform_users pu
                   LEFT JOIN platform_roles pr ON pr.id = pu.role_id WHERE pu.id = ?`, session.user_id);
    if (!u || u.deleted_at || u.status !== 'Active') return null;
    return {
      type: 'platform', id: u.id, name: u.name, email: u.email, mobile: u.mobile, emp_code: u.emp_code,
      designation: u.designation, role: u.role_name, roleId: u.role_id, photo: u.photo, address: u.address,
      platformPerms: json(u.role_perms, {}), sid: session.id,
    };
  }
  const u = get(`SELECT u.*, r.name AS role_name, r.base, r.permissions AS role_perms, r.status AS role_status
                 FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?`, session.user_id);
  if (!u || u.deleted_at || u.status !== 'Active') return null;
  const company = get('SELECT id, name, status, theme, logo, deleted_at FROM companies WHERE id = ?', u.company_id);
  if (!company || company.deleted_at || company.status !== 'Active') return null;
  const sub = subscriptionState(u.company_id);
  const user = {
    type: 'company', id: u.id, company_id: u.company_id, name: u.name, mobile: u.mobile, email: u.email,
    emp_code: u.emp_code, photo: u.photo, role: u.role_name, roleId: u.role_id, base: u.base, baseLabel: BASE_ROLES[u.base],
    manager_id: u.manager_id, language: u.language,
    permissions: permissionsFor({ base: u.base, permissions: u.role_perms }),
    company: { id: company.id, name: company.name, theme: company.theme, logo: company.logo },
    subscription: sub, readOnly: false, renewOnly: false, sid: session.id,
  };
  // Grace period: Admin/Director read-only + renew; after grace, only renewal page (PRD §4 rule 4).
  if (sub.state === 'grace') {
    if (!['admin', 'director'].includes(u.base)) return { ...user, blocked: 'Your company plan has expired. Ask your Admin to renew.' };
    user.readOnly = true;
  } else if (sub.state === 'expired') {
    if (!['admin', 'director'].includes(u.base)) return { ...user, blocked: 'Your company plan has expired. Ask your Admin to renew.' };
    user.renewOnly = true; user.readOnly = true;
  }
  if (session.impersonator_id) {
    const imp = get('SELECT id, name FROM users WHERE id = ?', session.impersonator_id);
    user.impersonator = imp;
  }
  return user;
}

/** Express middleware: attaches req.user when a valid bearer token / cookie is present. */
export function loadUser(req, _res, next) {
  const hdr = req.headers.authorization || '';
  const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : req.cookies?.reg_token;
  if (!token) return next();
  let payload;
  try { payload = jwt.verify(token, JWT_SECRET); } catch { return next(); }
  const s = get('SELECT * FROM sessions WHERE id = ?', payload.sid);
  if (!s || s.revoked) return next();
  const timeoutMin = s.user_type === 'company' ? companySettings(s.company_id).security?.sessionTimeoutMin || 30 : PLATFORM_TIMEOUT_MIN;
  const isMobileClient = String(req.headers['x-client'] || '') === 'mobile';
  if (!isMobileClient && Date.now() - s.last_seen > timeoutMin * 60 * 1000) {
    run('UPDATE sessions SET revoked = 1 WHERE id = ?', s.id);
    req.sessionExpired = true;
    return next();
  }
  if (Date.now() - s.last_seen > 30 * 1000) run('UPDATE sessions SET last_seen = ? WHERE id = ?', Date.now(), s.id);
  const user = buildUser(s);
  if (!user) return next();
  req.user = user;
  next();
}

export function requireAuth(type) {
  return (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, req.sessionExpired ? 'Your session timed out. Please log in again.' : 'Please log in'));
    if (type && req.user.type !== type) return next(new HttpError(403, 'Wrong portal for this account'));
    if (req.user.blocked) return next(new HttpError(402, req.user.blocked));
    const url = req.originalUrl || '';
    if (req.user.renewOnly && !/^\/api\/(subscription|auth|notifications|meta|profile)/.test(url)) {
      return next(new HttpError(402, 'Your plan and grace period have ended. Renew to continue.', { renewOnly: true }));
    }
    next();
  };
}

// ---------------- OTP ----------------
function findAccount(portal, channel, identifier) {
  const id = String(identifier || '').trim();
  if (!id) return null;
  if (channel === 'email') {
    const e = id.toLowerCase();
    return portal === 'platform'
      ? get("SELECT * FROM platform_users WHERE lower(email) = ? AND deleted_at IS NULL", e)
      : get("SELECT * FROM users WHERE lower(email) = ? AND deleted_at IS NULL ORDER BY id LIMIT 1", e);
  }
  const d = id.replace(/\D/g, '').slice(-10);
  if (d.length !== 10) return null;
  const q = portal === 'platform' ? 'platform_users' : 'users';
  return get(`SELECT * FROM ${q} WHERE replace(replace(mobile,' ',''),'+91','') = ? AND deleted_at IS NULL ORDER BY id LIMIT 1`, d);
}

const keyOf = (channel, identifier) => channel === 'email' ? String(identifier).trim().toLowerCase() : String(identifier).replace(/\D/g, '').slice(-10);

function checkLock(portal, key) {
  const l = get('SELECT * FROM login_locks WHERE portal = ? AND identifier = ?', portal, key);
  if (l?.locked_until && l.locked_until > Date.now()) {
    const mins = Math.ceil((l.locked_until - Date.now()) / 60000);
    throw new HttpError(429, `Too many wrong attempts. Login is locked for ${mins} more minute${mins === 1 ? '' : 's'}.`);
  }
}

export function requestOtp({ portal, channel = 'mobile', identifier }) {
  if (!['platform', 'company'].includes(portal)) throw new HttpError(400, 'Unknown portal');
  const key = keyOf(channel, identifier);
  checkLock(portal, key);
  const acct = findAccount(portal, channel, identifier);
  if (!acct) throw new HttpError(404, channel === 'email' ? 'No account found with this email' : 'No account found with this mobile number');
  if (acct.status !== 'Active') throw new HttpError(403, 'This account is deactivated. Contact your administrator.');
  if (portal === 'company') {
    const c = get('SELECT status, deleted_at FROM companies WHERE id = ?', acct.company_id);
    if (!c || c.deleted_at || c.status !== 'Active') throw new HttpError(403, 'This company account is not active. Contact Real eState Guru support.');
  }
  const existing = get('SELECT * FROM otps WHERE portal = ? AND identifier = ? AND used = 0 ORDER BY id DESC LIMIT 1', portal, key);
  let resends = 0;
  if (existing && existing.expires_at > Date.now()) {
    resends = existing.resends + 1;
    if (resends > MAX_RESENDS) throw new HttpError(429, 'Maximum 3 resends reached. Try again after the current OTP expires.');
    run('UPDATE otps SET used = 1 WHERE id = ?', existing.id);
  }
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  insert('otps', { portal, identifier: key, code, expires_at: Date.now() + OTP_TTL_MS, resends, created_at: Date.now() });
  console.log(`[OTP] ${portal} ${channel} ${key} → ${code}`);
  const masked = channel === 'email' ? key.replace(/^(.).*(@.*)$/, '$1•••$2') : `+91 ${key.slice(0, 5)} ${key.slice(5)}`;
  return { ok: true, sentTo: masked, channel, expiresIn: OTP_TTL_MS / 1000, resendsLeft: MAX_RESENDS - resends, ...(DEV_OTP ? { devOtp: code } : {}) };
}

export function verifyOtp(req, { portal, channel = 'mobile', identifier, code }) {
  const key = keyOf(channel, identifier);
  checkLock(portal, key);
  const otp = get('SELECT * FROM otps WHERE portal = ? AND identifier = ? AND used = 0 ORDER BY id DESC LIMIT 1', portal, key);
  if (!otp || otp.expires_at < Date.now()) throw new HttpError(400, 'OTP expired. Request a new one.');
  if (String(code).trim() !== otp.code) {
    run('UPDATE otps SET attempts = attempts + 1 WHERE id = ?', otp.id);
    run(`INSERT INTO login_locks(portal, identifier, failed) VALUES(?, ?, 1)
         ON CONFLICT(portal, identifier) DO UPDATE SET failed = failed + 1`, portal, key);
    const l = get('SELECT failed FROM login_locks WHERE portal = ? AND identifier = ?', portal, key);
    if (l.failed >= MAX_FAILS) {
      run('UPDATE login_locks SET locked_until = ?, failed = 0 WHERE portal = ? AND identifier = ?', Date.now() + LOCK_MS, portal, key);
      throw new HttpError(429, 'Too many wrong attempts. Login is locked for 30 minutes.');
    }
    throw new HttpError(400, `Wrong OTP. ${MAX_FAILS - l.failed} attempt${MAX_FAILS - l.failed === 1 ? '' : 's'} left.`);
  }
  run('UPDATE otps SET used = 1 WHERE id = ?', otp.id);
  run('DELETE FROM login_locks WHERE portal = ? AND identifier = ?', portal, key);
  const acct = findAccount(portal, channel, identifier);
  if (!acct) throw new HttpError(404, 'Account not found');
  const { token, sid } = createSession(req, { userType: portal, userId: acct.id, companyId: acct.company_id ?? null });
  const user = buildUser(get('SELECT * FROM sessions WHERE id = ?', sid));
  if (!user) throw new HttpError(403, 'This account cannot log in right now');
  if (user.blocked) { run('UPDATE sessions SET revoked = 1 WHERE id = ?', sid); throw new HttpError(402, user.blocked); }
  return { token, user };
}
