// Leave (PRD §6.7): apply, balances, manager approval (Admin/Director override), attendance sync, holiday calendar.
import { Router } from 'express';
import { h, bad, forbidden, notFound, requirePerm, audit, notify, companySettings, all, get, run, insert, update, nowIso } from '../lib/common.js';
import { scopeUserIds, adminIds, BASE_ROLES } from '../lib/rbac.js';
import { istNow, eachDay, nonWorking, idsIn, canApproveFor, managerOf, employee } from '../lib/people-util.js';

const r = Router();

function workingDays(cid, from, to, settings) {
  return eachDay(from, to).filter((d) => !nonWorking(cid, d, settings));
}

function balances(cid, userId, settings) {
  const year = istNow().date.slice(0, 4);
  return (settings.leaveTypes || []).map((t) => {
    const used = get("SELECT COALESCE(SUM(days),0) d FROM leaves WHERE user_id = ? AND type = ? AND status = 'Approved' AND substr(from_date,1,4) = ?", userId, t.name, year).d;
    const pending = get("SELECT COALESCE(SUM(days),0) d FROM leaves WHERE user_id = ? AND type = ? AND status = 'Pending' AND substr(from_date,1,4) = ?", userId, t.name, year).d;
    return { type: t.name, quota: t.quota, used, pending, left: t.quota > 0 ? Math.max(0, t.quota - used) : null };
  });
}

const SELECT = `SELECT l.*, u.name AS user_name, u.photo, r.name AS role, r.base, m.name AS approver_name, mr.name AS approver_role
  FROM leaves l JOIN users u ON u.id = l.user_id JOIN roles r ON r.id = u.role_id
  LEFT JOIN users m ON m.id = l.approver_id LEFT JOIN roles mr ON mr.id = m.role_id`;

r.get('/', requirePerm('leave'), h((req, res) => {
  const u = req.user; const cid = u.company_id;
  const view = req.query.view || (['admin', 'director', 'hr'].includes(u.base) ? 'all' : u.base === 'executive' ? 'mine' : 'team');
  const where = ['l.company_id = ?']; const p = [cid];
  if (view === 'mine') { where.push('l.user_id = ?'); p.push(u.id); }
  else if (view === 'team') { const ids = scopeUserIds(u); const sc = idsIn('l.user_id', ids === null ? null : ids.filter((x) => x !== u.id)); where.push(sc.sql); p.push(...sc.params); }
  else if (view === 'all') { if (!['admin', 'director', 'hr'].includes(u.base)) throw forbidden(); }
  if (req.query.user_id) { where.push('l.user_id = ?'); p.push(req.query.user_id); }
  if (req.query.type) { where.push('l.type = ?'); p.push(req.query.type); }
  const base = [...where]; const bp = [...p];
  if (req.query.status) { where.push('l.status = ?'); p.push(req.query.status); }
  const items = all(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY l.status = 'Pending' DESC, l.from_date DESC LIMIT 300`, ...p)
    .map((l) => ({ ...l, canDecide: l.status === 'Pending' && canApproveFor(u, l.user_id, 'leave'), approver_role: l.approver_role || (l.approver_id ? null : 'Admin / Director') }));
  const counts = Object.fromEntries(all(`SELECT l.status, COUNT(*) n FROM leaves l WHERE ${base.join(' AND ')} GROUP BY l.status`, ...bp).map((x) => [x.status, x.n]));
  counts.All = Object.values(counts).reduce((a, b) => a + b, 0);
  const settings = companySettings(cid); const year = istNow().date.slice(0, 4);
  const policy = (settings.leaveTypes || []).map((t) => ({ ...t, usedCompany: get("SELECT COALESCE(SUM(days),0) d FROM leaves WHERE company_id = ? AND type = ? AND status = 'Approved' AND substr(from_date,1,4) = ?", cid, t.name, year).d }));
  res.json({ items, counts, view, policy, canApply: !['admin', 'director'].includes(u.base) && (u.permissions?.leave || []).includes('add'), canApprove: (u.permissions?.leave || []).includes('approve') });
}));

r.get('/balances', requirePerm('leave'), h((req, res) => {
  const u = req.user; const id = Number(req.query.user_id || u.id);
  if (id !== u.id) { const ids = scopeUserIds(u); if (ids !== null && !ids.includes(id)) throw forbidden(); }
  res.json({ balances: balances(u.company_id, id, companySettings(u.company_id)), approver: managerOf(id) });
}));

r.get('/holidays', requirePerm('leave'), h((req, res) => {
  const s = companySettings(req.user.company_id);
  res.json({ holidays: [...(s.holidays || [])].sort((a, b) => a.date.localeCompare(b.date)), weekOffs: s.weekOffs || [] });
}));

r.post('/', requirePerm('leave', 'add'), h((req, res) => {
  const u = req.user; const cid = u.company_id; const settings = companySettings(cid);
  if (['admin', 'director'].includes(u.base)) throw bad('Admin and Director do not apply for leave');
  const { type, from_date, reason, attachment } = req.body || {};
  const half = !!req.body.half_day;
  const to_date = half ? from_date : req.body.to_date || from_date;
  const lt = (settings.leaveTypes || []).find((t) => t.name === type);
  if (!lt) throw bad('Choose a leave type');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from_date || '') || !/^\d{4}-\d{2}-\d{2}$/.test(to_date || '')) throw bad('Choose the leave dates');
  if (to_date < from_date) throw bad('“To” date must be on or after the “From” date');
  if (!String(reason || '').trim()) throw bad('Enter a reason');
  const working = workingDays(cid, from_date, to_date, settings);
  if (!working.length) throw bad('Those dates are week-offs or holidays — no leave needed');
  const days = half ? 0.5 : working.length;
  const overlap = get("SELECT id FROM leaves WHERE user_id = ? AND status IN ('Pending','Approved') AND from_date <= ? AND to_date >= ?", u.id, to_date, from_date);
  if (overlap) throw bad('You already have a leave request covering some of these dates');
  if (lt.quota > 0) {
    const b = balances(cid, u.id, settings).find((x) => x.type === type);
    if (days > b.quota - b.used - b.pending) throw bad(`Only ${Math.max(0, b.quota - b.used - b.pending)} ${type.toLowerCase()} day(s) left this year (including pending requests)`);
  }
  const approver = u.manager_id || null;
  const id = insert('leaves', { company_id: cid, user_id: u.id, type, from_date, to_date, half_day: half ? 1 : 0, days, reason: String(reason).trim(), attachment: attachment || null, approver_id: approver });
  const to = approver ? [approver] : adminIds(cid).filter((x) => x !== u.id);
  notify('company', to, { companyId: cid, type: 'leave_request', title: 'Leave request', body: `${u.name} · ${type} · ${days} day${days === 1 ? '' : 's'}`, link: '/leave' });
  audit(req, 'apply_leave', 'leave', id, { type, from_date, to_date, days });
  res.json({ id, days });
}));

r.post('/:id/decide', requirePerm('leave', 'approve'), h((req, res) => {
  const u = req.user; const cid = u.company_id; const settings = companySettings(cid);
  const l = get('SELECT * FROM leaves WHERE id = ? AND company_id = ?', req.params.id, cid); if (!l) throw notFound('Leave request not found');
  const status = req.body?.status;
  if (!['Approved', 'Rejected'].includes(status)) throw bad('Choose Approve or Reject');
  const override = ['admin', 'director'].includes(u.base);
  if (!canApproveFor(u, l.user_id, 'leave')) throw forbidden('Only the reporting manager, Admin or Director can decide this request');
  if (l.status !== 'Pending' && !override) throw bad(`This request is already ${l.status.toLowerCase()}`);
  if (l.status === status) throw bad(`Already ${status.toLowerCase()}`);
  if (status === 'Rejected' && !String(req.body.remark || '').trim()) throw bad('Enter a reason for rejecting');
  update('leaves', l.id, { status, remark: req.body.remark || null, decided_by_name: `${u.name} (${BASE_ROLES[u.base]})`, decided_at: nowIso(), approver_id: l.approver_id || u.id });
  const emp = employee(cid, l.user_id);
  if (status === 'Approved') {
    for (const d of workingDays(cid, l.from_date, l.to_date, settings)) {
      const ex = get('SELECT id, check_in FROM attendance WHERE user_id = ? AND date = ?', l.user_id, d);
      const type = l.half_day ? 'Half day' : 'On leave';
      if (ex) { if (!ex.check_in || l.half_day) run('UPDATE attendance SET type = ?, marked_by = ?, marked_by_name = ? WHERE id = ?', type, u.id, `${u.name} (leave approved)`, ex.id); }
      else insert('attendance', { company_id: cid, user_id: l.user_id, date: d, type, marked_by: u.id, marked_by_name: `${u.name} (leave approved)` });
    }
  } else if (l.status === 'Approved') { // override: undo leave attendance
    run("DELETE FROM attendance WHERE user_id = ? AND date BETWEEN ? AND ? AND type IN ('On leave','Half day') AND check_in IS NULL", l.user_id, l.from_date, l.to_date);
  }
  notify('company', l.user_id, { companyId: cid, type: 'leave_decision', title: `Leave ${status.toLowerCase()}`, body: `${l.type} · ${l.from_date}${l.to_date !== l.from_date ? ` to ${l.to_date}` : ''}${req.body.remark ? ` · ${req.body.remark}` : ''}`, link: '/leave' });
  audit(req, `leave_${status.toLowerCase()}`, 'leave', l.id, { employee: emp?.name, override: l.status !== 'Pending' });
  res.json({ ok: true });
}));

r.post('/:id/cancel', requirePerm('leave'), h((req, res) => {
  const u = req.user;
  const l = get('SELECT * FROM leaves WHERE id = ? AND company_id = ?', req.params.id, u.company_id); if (!l) throw notFound('Leave request not found');
  if (l.user_id !== u.id) throw forbidden('You can only cancel your own requests');
  if (l.status !== 'Pending') throw bad('Only pending requests can be cancelled');
  run('DELETE FROM leaves WHERE id = ?', l.id);
  audit(req, 'cancel_leave', 'leave', l.id);
  res.json({ ok: true });
}));

export default r;
