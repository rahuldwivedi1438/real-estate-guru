// Expenses (PRD §6.8): add (office or mapped to lead/client), proof rules per category, approval by reporting
// manager or above, Draft → Submitted → Approved/Rejected → Reimbursed, reports + CSV export.
import { Router } from 'express';
import { h, bad, forbidden, notFound, requirePerm, audit, notify, companySettings, toCsv, sendCsv, paginate, all, get, run, insert, update } from '../lib/common.js';
import { scopeUserIds, scopeSql, adminIds, BASE_ROLES } from '../lib/rbac.js';
import { istNow, idsIn, canApproveFor, managerOf } from '../lib/people-util.js';

const r = Router();

const SELECT = `SELECT e.*, u.name AS user_name, u.photo, r.name AS role, l.name AS lead_name, c.name AS client_name, p.name AS project_name
  FROM expenses e JOIN users u ON u.id = e.user_id JOIN roles r ON r.id = u.role_id
  LEFT JOIN leads l ON l.id = e.lead_id LEFT JOIN clients c ON c.id = e.client_id
  LEFT JOIN projects p ON p.id = COALESCE(e.project_id, c.project_id)`;

function filters(req) {
  const u = req.user; const q = req.query;
  const tab = q.tab || (['admin', 'director'].includes(u.base) ? 'all' : 'mine');
  const where = ['e.company_id = ?']; const p = [u.company_id];
  if (tab === 'mine') { where.push('e.user_id = ?'); p.push(u.id); }
  else if (tab === 'team') {
    const ids = scopeUserIds(u);
    const sc = idsIn('e.user_id', ids === null ? null : ids.filter((x) => x !== u.id)); where.push(sc.sql, "e.status != 'Draft'"); p.push(...sc.params);
    if (ids === null) { where.push('e.user_id != ?'); p.push(u.id); }
  } else if (tab === 'all') {
    if (!['admin', 'director'].includes(u.base)) { const sc = scopeSql(u, 'e.user_id'); where.push(sc.sql); p.push(...sc.params); }
    where.push("(e.status != 'Draft' OR e.user_id = ?)"); p.push(u.id);
  }
  if (q.user_id) { where.push('e.user_id = ?'); p.push(q.user_id); }
  if (q.category) { where.push('e.category = ?'); p.push(q.category); }
  if (q.project_id) { where.push('COALESCE(e.project_id, c.project_id) = ?'); p.push(q.project_id); }
  if (q.mapped) { where.push('e.mapped_type = ?'); p.push(q.mapped); }
  if (q.from) { where.push('e.date >= ?'); p.push(q.from); }
  if (q.to) { where.push('e.date <= ?'); p.push(q.to); }
  if (q.q) { where.push('(e.description LIKE ? OR u.name LIKE ?)'); p.push(`%${q.q}%`, `%${q.q}%`); }
  const base = { where: [...where], p: [...p] };
  if (q.status) { where.push('e.status = ?'); p.push(q.status); }
  return { tab, where, p, base };
}

r.get('/', requirePerm('expenses'), h((req, res) => {
  const u = req.user;
  const { tab, where, p, base } = filters(req);
  const { limit, offset, page, pageSize } = paginate(req);
  const from = `FROM expenses e JOIN users u ON u.id = e.user_id LEFT JOIN clients c ON c.id = e.client_id`;
  const total = get(`SELECT COUNT(*) n ${from} WHERE ${where.join(' AND ')}`, ...p).n;
  const items = all(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY e.date DESC, e.id DESC LIMIT ? OFFSET ?`, ...p, limit, offset)
    .map((e) => ({ ...e, canDecide: e.status === 'Submitted' && canApproveFor(u, e.user_id, 'expenses'), canReimburse: e.status === 'Approved' && canApproveFor(u, e.user_id, 'expenses') && ['admin', 'director'].includes(u.base), mine: e.user_id === u.id }));
  const month = istNow().date.slice(0, 7);
  const sum = (cond, ...extra) => get(`SELECT COALESCE(SUM(e.amount),0) amount, COUNT(*) n ${from} WHERE ${[...base.where, cond].join(' AND ')}`, ...base.p, ...extra);
  const summary = {
    month: sum("substr(e.date,1,7) = ? AND e.status != 'Draft'", month), pending: sum("e.status = 'Submitted'"),
    toReimburse: sum("e.status = 'Approved'"), rejected: sum("e.status = 'Rejected'"),
  };
  const counts = Object.fromEntries(all(`SELECT e.status, COUNT(*) n ${from} WHERE ${base.where.join(' AND ')} GROUP BY e.status`, ...base.p).map((x) => [x.status, x.n]));
  const byCategory = all(`SELECT e.category AS label, SUM(e.amount) AS value ${from} WHERE ${base.where.join(' AND ')} AND e.status IN ('Submitted','Approved','Reimbursed') GROUP BY e.category ORDER BY value DESC`, ...base.p);
  res.json({ items, total, page, pageSize, tab, summary, counts, byCategory, canApprove: (u.permissions?.expenses || []).includes('approve') });
}));

r.get('/export', requirePerm('expenses'), h((req, res) => {
  const { where, p } = filters(req);
  const rows = all(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY e.date DESC`, ...p);
  audit(req, 'export', 'expenses', null, { records: rows.length });
  insert('data_logs', { company_id: req.user.company_id, kind: 'export', module: 'expenses', records: rows.length, file_name: 'expenses.csv', by_name: req.user.name });
  sendCsv(res, 'expenses.csv', toCsv(rows, [
    { label: 'Date', key: 'date' }, { label: 'Employee', key: 'user_name' }, { label: 'Role', key: 'role' }, { label: 'Category', key: 'category' },
    { label: 'Description', key: 'description' }, { label: 'Mapped to', get: (x) => (x.mapped_type === 'office' ? 'Office' : x.lead_name ? `Lead · ${x.lead_name}` : x.client_name ? `Client · ${x.client_name}` : '') },
    { label: 'Project', key: 'project_name' }, { label: 'Amount (₹)', key: 'amount' }, { label: 'Status', key: 'status' }, { label: 'Decided by', key: 'decided_by_name' }, { label: 'Reject reason', key: 'reject_reason' },
  ]));
}));

/** Lead / client picker for mapping (user's data scope). */
r.get('/lookup', requirePerm('expenses'), h((req, res) => {
  const u = req.user; const q = `%${String(req.query.q || '').trim()}%`;
  const ids = u.base === 'executive' ? [u.id] : scopeUserIds(u);
  const ls = idsIn('l.assignee_id', ids); const cs = ids === null ? { sql: '1=1', params: [] } : { sql: `(c.assignee_id IN (${ids.map(() => '?').join(',') || 'NULL'}) OR c.second_assignee_id IN (${ids.map(() => '?').join(',') || 'NULL'}))`, params: [...ids, ...ids] };
  const leads = all(`SELECT l.id, l.name, l.mobile, l.project_ids FROM leads l WHERE l.company_id = ? AND l.deleted_at IS NULL AND ${ls.sql} AND (l.name LIKE ? OR replace(l.mobile,' ','') LIKE ?) ORDER BY l.updated_at DESC LIMIT 8`, u.company_id, ...ls.params, q, q.replace(/\s/g, ''));
  const clients = all(`SELECT c.id, c.name, c.mobile, c.unit_label, p.name AS project FROM clients c LEFT JOIN projects p ON p.id = c.project_id WHERE c.company_id = ? AND c.deleted_at IS NULL AND ${cs.sql} AND (c.name LIKE ? OR replace(c.mobile,' ','') LIKE ?) LIMIT 6`, u.company_id, ...cs.params, q, q.replace(/\s/g, ''));
  res.json({ leads, clients });
}));

r.get('/approver', requirePerm('expenses'), h((req, res) => res.json({ approver: managerOf(req.user.id) })));

function build(req, body, existing) {
  const u = req.user; const cid = u.company_id; const settings = companySettings(cid);
  const date = body.date ?? existing?.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw bad('Choose the expense date');
  if (date > istNow().date) throw bad('Expense date cannot be in the future');
  const category = body.category ?? existing?.category;
  const cat = (settings.expenseCategories || []).find((c) => c.name === category);
  if (!cat) throw bad('Choose an expense type');
  const amount = Math.round(Number(body.amount ?? existing?.amount));
  if (!amount || amount <= 0) throw bad('Enter an amount greater than zero');
  if (amount > 10000000) throw bad('Amount looks too large');
  const description = String(body.description ?? existing?.description ?? '').trim();
  if (!description) throw bad('Enter a description');
  const mapped = (body.mapped_type ?? existing?.mapped_type) === 'lead' ? 'lead' : 'office';
  let lead_id = null; let client_id = null; let project_id = body.project_id ? Number(body.project_id) : null;
  if (mapped === 'lead') {
    lead_id = body.lead_id !== undefined ? Number(body.lead_id) || null : existing?.lead_id;
    client_id = body.client_id !== undefined ? Number(body.client_id) || null : existing?.client_id;
    if (!lead_id && !client_id) throw bad('Pick the lead or client this expense is for');
    if (lead_id) { const l = get('SELECT id, project_ids FROM leads WHERE id = ? AND company_id = ?', lead_id, cid); if (!l) throw bad('Lead not found'); project_id = project_id || JSON.parse(l.project_ids || '[]')[0] || null; }
    if (client_id) { const c = get('SELECT id, project_id FROM clients WHERE id = ? AND company_id = ?', client_id, cid); if (!c) throw bad('Client not found'); project_id = project_id || c.project_id; }
  }
  const proof = body.proof !== undefined ? body.proof || null : existing?.proof ?? null;
  return { cat, data: { date, category, amount, description, mapped_type: mapped, lead_id, client_id, project_id, proof } };
}

function notifyApprover(req, exp) {
  const u = req.user;
  const to = u.manager_id ? [u.manager_id] : adminIds(u.company_id).filter((x) => x !== u.id);
  notify('company', to, { companyId: u.company_id, type: 'expense_request', title: 'Expense submitted', body: `${u.name} · ${exp.category} · ₹${exp.amount.toLocaleString('en-IN')}`, link: '/expenses?tab=team' });
}

r.post('/', requirePerm('expenses', 'add'), h((req, res) => {
  const u = req.user;
  const { cat, data } = build(req, req.body || {});
  const draft = !!req.body.draft;
  if (!draft && cat.proofRequired && !data.proof) throw bad(`Attach a proof (invoice or payment screenshot) — it is required for ${data.category}`);
  const status = draft ? 'Draft' : ['admin'].includes(u.base) ? 'Approved' : 'Submitted';
  const id = insert('expenses', { company_id: u.company_id, user_id: u.id, ...data, status, ...(status === 'Approved' ? { approver_id: u.id, decided_by_name: `${u.name} (Admin, self)` } : {}) });
  if (status === 'Submitted') notifyApprover(req, data);
  audit(req, 'create', 'expense', id, { amount: data.amount, status });
  res.json({ id, status });
}));

r.put('/:id', requirePerm('expenses', 'add'), h((req, res) => {
  const u = req.user;
  const e = get('SELECT * FROM expenses WHERE id = ? AND company_id = ?', req.params.id, u.company_id); if (!e) throw notFound('Expense not found');
  if (e.user_id !== u.id) throw forbidden('You can only edit your own expenses');
  if (!['Draft', 'Submitted', 'Rejected'].includes(e.status)) throw bad(`An ${e.status.toLowerCase()} expense cannot be edited`);
  const { cat, data } = build(req, req.body || {}, e);
  const submit = req.body.draft === false || (e.status !== 'Draft' && !req.body.draft);
  if (submit && cat.proofRequired && !data.proof) throw bad(`Attach a proof — it is required for ${data.category}`);
  const status = req.body.draft ? 'Draft' : 'Submitted';
  update('expenses', e.id, { ...data, status, reject_reason: null, decided_by_name: null, approver_id: null });
  if (status === 'Submitted') notifyApprover(req, data);
  audit(req, 'update', 'expense', e.id, { status });
  res.json({ ok: true, status });
}));

r.post('/:id/decide', requirePerm('expenses', 'approve'), h((req, res) => {
  const u = req.user;
  const e = get('SELECT * FROM expenses WHERE id = ? AND company_id = ?', req.params.id, u.company_id); if (!e) throw notFound('Expense not found');
  const status = req.body?.status;
  if (!['Approved', 'Rejected'].includes(status)) throw bad('Choose Approve or Reject');
  if (e.status !== 'Submitted') throw bad(`This expense is ${e.status.toLowerCase()}`);
  if (!canApproveFor(u, e.user_id, 'expenses')) throw forbidden('Only the reporting manager or above can approve this expense');
  if (status === 'Rejected' && !String(req.body.reason || '').trim()) throw bad('Enter a reason for rejecting');
  update('expenses', e.id, { status, approver_id: u.id, decided_by_name: `${u.name} (${BASE_ROLES[u.base]})`, reject_reason: status === 'Rejected' ? req.body.reason : null });
  notify('company', e.user_id, { companyId: u.company_id, type: 'expense_decision', title: `Expense ${status.toLowerCase()}`, body: `${e.category} · ₹${e.amount.toLocaleString('en-IN')}${status === 'Rejected' ? ` · ${req.body.reason}` : ''}`, link: '/expenses' });
  audit(req, `expense_${status.toLowerCase()}`, 'expense', e.id, { amount: e.amount });
  res.json({ ok: true });
}));

r.post('/:id/reimburse', requirePerm('expenses', 'approve'), h((req, res) => {
  const u = req.user;
  if (!['admin', 'director'].includes(u.base)) throw forbidden('Only Admin or Director can mark expenses reimbursed');
  const e = get('SELECT * FROM expenses WHERE id = ? AND company_id = ?', req.params.id, u.company_id); if (!e) throw notFound('Expense not found');
  if (e.status !== 'Approved') throw bad('Only approved expenses can be reimbursed');
  update('expenses', e.id, { status: 'Reimbursed' });
  notify('company', e.user_id, { companyId: u.company_id, type: 'expense_decision', title: 'Expense reimbursed', body: `${e.category} · ₹${e.amount.toLocaleString('en-IN')}`, link: '/expenses' });
  audit(req, 'expense_reimbursed', 'expense', e.id, { amount: e.amount });
  res.json({ ok: true });
}));

r.delete('/:id', requirePerm('expenses', 'add'), h((req, res) => {
  const u = req.user;
  const e = get('SELECT * FROM expenses WHERE id = ? AND company_id = ?', req.params.id, u.company_id); if (!e) throw notFound('Expense not found');
  if (e.user_id !== u.id) throw forbidden('You can only delete your own expenses');
  if (!['Draft', 'Submitted'].includes(e.status)) throw bad('Only drafts or not-yet-decided expenses can be deleted');
  run('DELETE FROM expenses WHERE id = ?', e.id);
  audit(req, 'delete', 'expense', e.id);
  res.json({ ok: true });
}));

export default r;
