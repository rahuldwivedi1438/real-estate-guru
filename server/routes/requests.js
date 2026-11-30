// Administration requests (PRD §6.9) + Reception appointment log with "create lead from walk-in".
import { Router } from 'express';
import { h, bad, forbidden, notFound, requirePerm, audit, notify, companySettings, assertWithinLimit, normMobile, digits, all, get, insert, update, nowIso } from '../lib/common.js';
import { scopeUserIds, adminIds, BASE_ROLES } from '../lib/rbac.js';
import { istNow, idsIn, employee } from '../lib/people-util.js';

const r = Router();
const code = (id) => `REQ-${String(id).padStart(4, '0')}`;

/** Who may decide a request: Admin/Director always; a Manager/TL with approve permission for their own team. */
function canDecide(u, req) {
  if (!(u.permissions?.requests || []).includes('approve')) return false;
  if (['admin', 'director'].includes(u.base)) return true;
  if (req.user_id === u.id) return false;
  const ids = scopeUserIds(u);
  return ids === null || ids.includes(req.user_id);
}

const SELECT = `SELECT q.*, u.name AS user_name, u.photo, r.name AS role, m.name AS manager_name, mr.name AS manager_role, mr.base AS manager_base
  FROM admin_requests q JOIN users u ON u.id = q.user_id JOIN roles r ON r.id = u.role_id
  LEFT JOIN users m ON m.id = u.manager_id LEFT JOIN roles mr ON mr.id = m.role_id`;

r.get('/', requirePerm('requests'), h((req, res) => {
  const u = req.user; const cid = u.company_id;
  const where = ['q.company_id = ?']; const p = [cid];
  if (!['admin', 'director', 'hr'].includes(u.base)) {
    const ids = (u.permissions?.requests || []).includes('approve') ? scopeUserIds(u) : [u.id];
    const sc = idsIn('q.user_id', ids); where.push(sc.sql); p.push(...sc.params);
  }
  if (req.query.mine === '1') { where.push('q.user_id = ?'); p.push(u.id); }
  if (req.query.category) { where.push('q.category = ?'); p.push(req.query.category); }
  const base = [...where]; const bp = [...p];
  if (req.query.status) { where.push('q.status = ?'); p.push(req.query.status); }
  const items = all(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY q.status = 'Pending' DESC, q.id DESC LIMIT 300`, ...p).map((x) => ({
    ...x, code: code(x.id), canDecide: x.status === 'Pending' && canDecide(u, x), canComplete: x.status === 'Approved' && canDecide(u, x), mine: x.user_id === u.id,
    approver: x.decided_by_name || (x.manager_name && ['manager', 'director', 'admin'].includes(x.manager_base) ? `${x.manager_name} (${x.manager_role}) or Director` : 'Director / Admin'),
  }));
  const counts = Object.fromEntries(all(`SELECT q.status, COUNT(*) n FROM admin_requests q WHERE ${base.join(' AND ')} GROUP BY q.status`, ...bp).map((x) => [x.status, x.n]));
  counts.All = Object.values(counts).reduce((a, b) => a + b, 0);
  res.json({ items, counts, canApprove: (u.permissions?.requests || []).includes('approve') });
}));

r.post('/', requirePerm('requests', 'add'), h((req, res) => {
  const u = req.user; const cid = u.company_id; const settings = companySettings(cid);
  const { category, description, attachment } = req.body || {};
  if (!(settings.requestCategories || []).includes(category)) throw bad('Choose a category');
  if (!String(description || '').trim()) throw bad('Describe what you need');
  const amount = req.body.amount === '' || req.body.amount == null ? null : Math.round(Number(req.body.amount));
  if (amount !== null && (Number.isNaN(amount) || amount < 0)) throw bad('Enter a valid amount');
  const id = insert('admin_requests', { company_id: cid, user_id: u.id, category, description: String(description).trim(), amount, attachment: attachment || null });
  const mgr = u.manager_id ? employee(cid, u.manager_id) : null;
  const to = new Set(adminIds(cid).filter((x) => x !== u.id));
  if (mgr && ['manager', 'director', 'admin'].includes(mgr.base)) to.add(mgr.id);
  notify('company', [...to], { companyId: cid, type: 'request', title: `New request ${code(id)}`, body: `${u.name} · ${category}${amount ? ` · ₹${amount.toLocaleString('en-IN')}` : ''}`, link: '/requests' });
  audit(req, 'raise_request', 'admin_request', id, { category, amount });
  res.json({ id, code: code(id) });
}));

r.post('/:id/decide', requirePerm('requests', 'approve'), h((req, res) => {
  const u = req.user;
  const q = get('SELECT * FROM admin_requests WHERE id = ? AND company_id = ?', req.params.id, u.company_id); if (!q) throw notFound('Request not found');
  const status = req.body?.status;
  if (!['Approved', 'Rejected'].includes(status)) throw bad('Choose Approve or Reject');
  if (q.status !== 'Pending') throw bad(`This request is already ${q.status.toLowerCase()}`);
  if (!canDecide(u, q)) throw forbidden('This request is routed to someone else');
  if (status === 'Rejected' && !String(req.body.remark || '').trim()) throw bad('Enter a reason for rejecting');
  update('admin_requests', q.id, { status, approver_id: u.id, decided_by_name: `${u.name} (${BASE_ROLES[u.base]})`, remark: req.body.remark || null });
  notify('company', q.user_id, { companyId: u.company_id, type: 'request_decision', title: `Request ${code(q.id)} ${status.toLowerCase()}`, body: `${q.category}${req.body.remark ? ` · ${req.body.remark}` : ''}`, link: '/requests' });
  audit(req, `request_${status.toLowerCase()}`, 'admin_request', q.id);
  res.json({ ok: true });
}));

r.post('/:id/complete', requirePerm('requests'), h((req, res) => {
  const u = req.user;
  const q = get('SELECT * FROM admin_requests WHERE id = ? AND company_id = ?', req.params.id, u.company_id); if (!q) throw notFound('Request not found');
  if (q.status !== 'Approved') throw bad('Only approved requests can be marked completed');
  if (!canDecide(u, q) && u.base !== 'hr') throw forbidden();
  update('admin_requests', q.id, { status: 'Completed', remark: req.body?.remark || q.remark });
  notify('company', q.user_id, { companyId: u.company_id, type: 'request_decision', title: `Request ${code(q.id)} completed`, body: q.category, link: '/requests' });
  audit(req, 'request_completed', 'admin_request', q.id);
  res.json({ ok: true });
}));

// ---------------- Reception appointment log ----------------
const canLog = (u) => ['admin', 'director', 'hr', 'manager'].includes(u.base);

r.get('/appointments', requirePerm('requests'), h((req, res) => {
  const u = req.user; if (!canLog(u)) throw forbidden();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : istNow().date;
  const items = all(`SELECT a.*, p.name AS project, m.name AS met_with_name, l.name AS lead_name FROM appointments a
    LEFT JOIN projects p ON p.id = a.project_id LEFT JOIN users m ON m.id = a.met_with LEFT JOIN leads l ON l.id = a.lead_id
    WHERE a.company_id = ? AND substr(a.in_time,1,10) = ? ORDER BY a.in_time DESC`, u.company_id, date);
  res.json({ date, items, canCreateLead: (u.permissions?.leads || []).includes('add') });
}));

r.post('/appointments', requirePerm('requests'), h((req, res) => {
  const u = req.user; if (!canLog(u)) throw forbidden();
  const b = req.body || {};
  const name = String(b.visitor_name || '').trim(); if (!name) throw bad('Enter the visitor’s name');
  const mobile = b.mobile ? normMobile(b.mobile) : null; if (b.mobile && !mobile) throw bad('Enter a valid 10-digit mobile number');
  const now = istNow();
  const inTime = b.in_time && /^\d{2}:\d{2}$/.test(b.in_time) ? `${now.date} ${b.in_time}:00` : now.stamp;
  if (b.met_with && !employee(u.company_id, b.met_with)) throw bad('Employee not found');
  const id = insert('appointments', { company_id: u.company_id, visitor_name: name, mobile, purpose: b.purpose || null, project_id: Number(b.project_id) || null, met_with: Number(b.met_with) || null, in_time: inTime, created_by: u.id });
  if (b.met_with && Number(b.met_with) !== u.id) notify('company', Number(b.met_with), { companyId: u.company_id, type: 'visitor', title: 'Visitor at reception', body: `${name}${b.purpose ? ` · ${b.purpose}` : ''}`, link: '/requests' });
  audit(req, 'log_visitor', 'appointment', id, { name });
  res.json({ id });
}));

r.post('/appointments/:id/out', requirePerm('requests'), h((req, res) => {
  const u = req.user; if (!canLog(u)) throw forbidden();
  const a = get('SELECT * FROM appointments WHERE id = ? AND company_id = ?', req.params.id, u.company_id); if (!a) throw notFound('Visit not found');
  if (a.out_time) throw bad('Already marked out');
  update('appointments', a.id, { out_time: istNow().stamp });
  res.json({ ok: true });
}));

/** Create a lead from a walk-in (duplicate check by mobile, source Walk-in). */
r.post('/appointments/:id/lead', requirePerm('leads', 'add'), h((req, res) => {
  const u = req.user; const cid = u.company_id;
  const a = get('SELECT * FROM appointments WHERE id = ? AND company_id = ?', req.params.id, cid); if (!a) throw notFound('Visit not found');
  if (a.lead_id) return res.json({ lead_id: a.lead_id, existing: true });
  if (!a.mobile) throw bad('Add the visitor’s mobile number to create a lead');
  const dup = get("SELECT id, name FROM leads WHERE company_id = ? AND replace(replace(mobile,' ',''),'+91','') = ? AND deleted_at IS NULL", cid, digits(a.mobile));
  if (dup) { update('appointments', a.id, { lead_id: dup.id }); return res.json({ lead_id: dup.id, existing: true, message: `Already a lead (${dup.name || a.mobile}) — linked this visit to it` }); }
  assertWithinLimit(cid, 'leads');
  const assignee = a.met_with && employee(cid, a.met_with)?.status === 'Active' ? a.met_with : null;
  const now = nowIso();
  const leadId = insert('leads', {
    company_id: cid, name: a.visitor_name, mobile: a.mobile, whatsapp: a.mobile, source: 'Walk-in', project_ids: a.project_id ? [a.project_id] : [],
    assignee_id: assignee, created_by: u.id, status: 'New', priority: 'Warm', created_at: now, updated_at: now, last_activity: now,
  });
  insert('lead_activities', { company_id: cid, lead_id: leadId, type: 'create', text: `Lead created from walk-in${a.purpose ? ` (${a.purpose})` : ''}`, by_user_id: u.id, by_name: u.name });
  if (assignee) {
    insert('lead_activities', { company_id: cid, lead_id: leadId, type: 'assign', text: `Assigned to ${employee(cid, assignee).name}`, by_user_id: u.id, by_name: u.name });
    if (assignee !== u.id) notify('company', assignee, { companyId: cid, type: 'lead_assigned', title: 'New lead assigned', body: `${a.visitor_name} · Walk-in`, link: `/leads/${leadId}` });
  }
  update('appointments', a.id, { lead_id: leadId });
  audit(req, 'create', 'lead', leadId, { from: 'walk-in' });
  res.json({ lead_id: leadId });
}));

export default r;
