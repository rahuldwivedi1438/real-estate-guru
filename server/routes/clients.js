// Clients + client finance (PRD §6.5, §6.6). Mounted at /api/clients behind requireAuth('company') + writable.
import { Router } from 'express';
import {
  h, bad, forbidden, notFound, requirePerm, audit, notify, companySettings, toCsv, sendCsv, paginate, today,
  all, get, insert, update, run, json, nowIso, addMonths,
} from '../lib/common.js';
import { can, inScope, scopeUserIds } from '../lib/rbac.js';
import { clientScopeSql, financeAccess, financeSummaries, financeSummary, clientInstalments, netPayable, chargesTotal, userName } from '../lib/clients-finance.js';

const r = Router();
r.use(requirePerm('clients', 'view'));

const TABS = { payment_due: 'Payment due', fully_paid: 'Fully paid', agreement_signed: 'Agreement signed', registry_done: 'Registry done', cancelled: 'Cancelled' };

function listWhere(req, { withTab = true } = {}) {
  const u = req.user;
  const sc = clientScopeSql(u);
  const where = ['c.company_id = ?', 'c.deleted_at IS NULL', sc.sql];
  const p = [u.company_id, ...sc.params];
  const { q, project, assignee, financier, status, from, to } = req.query;
  if (q) {
    const like = `%${q}%`; const dq = `%${String(q).replace(/\D/g, '') || '~'}%`;
    where.push("(c.name LIKE ? OR replace(c.mobile, ' ', '') LIKE ? OR c.unit_label LIKE ? OR c.email LIKE ?)"); p.push(like, dq, like, like);
  }
  if (project) { where.push('c.project_id = ?'); p.push(project); }
  if (assignee) { where.push('(c.assignee_id = ? OR c.second_assignee_id = ?)'); p.push(assignee, assignee); }
  if (financier) { if (financier === 'Self-funded') where.push("(c.financier_name IS NULL OR c.financier_name = '')"); else { where.push('c.financier_name = ?'); p.push(financier); } }
  if (status) { where.push('c.status = ?'); p.push(status); }
  if (from) { where.push('date(COALESCE(c.token_date, c.created_at)) >= ?'); p.push(from); }
  if (to) { where.push('date(COALESCE(c.token_date, c.created_at)) <= ?'); p.push(to); }
  if (withTab && TABS[req.query.tab]) { where.push('c.status = ?'); p.push(TABS[req.query.tab]); }
  return { sql: where.join(' AND '), params: p };
}

const SELECT = `SELECT c.*, p.name AS project_name, a.name AS assignee_name, b.name AS second_assignee_name
  FROM clients c LEFT JOIN projects p ON p.id = c.project_id LEFT JOIN users a ON a.id = c.assignee_id LEFT JOIN users b ON b.id = c.second_assignee_id`;

function decorate(req, rows) {
  const fa = financeAccess(req.user);
  const fin = financeSummaries(rows);
  return rows.map((c) => {
    const f = fin[c.id];
    const row = { ...c, other_charges: json(c.other_charges, []), payment_state: c.status === 'Cancelled' ? 'Cancelled' : f.overdue > 0 ? 'Overdue' : c.status };
    if (fa.view) Object.assign(row, { net_payable: f.netPayable, received: f.received, pending: f.pending, overdue: f.overdue, next_due: f.nextDue });
    return row;
  });
}

r.get('/', h((req, res) => {
  const w = listWhere(req);
  const { limit, offset, page, pageSize } = paginate(req);
  const sort = { name: 'c.name', deal: 'c.deal_value DESC', token: 'c.token_date DESC' }[req.query.sort] || 'COALESCE(c.token_date, c.created_at) DESC, c.id DESC';
  const total = get(`SELECT COUNT(*) n FROM clients c WHERE ${w.sql}`, ...w.params).n;
  const rows = all(`${SELECT} WHERE ${w.sql} ORDER BY ${sort} LIMIT ? OFFSET ?`, ...w.params, limit, offset);
  const base = listWhere(req, { withTab: false });
  const counts = { all: 0 };
  for (const x of all(`SELECT c.status, COUNT(*) n FROM clients c WHERE ${base.sql} GROUP BY c.status`, ...base.params)) {
    counts.all += x.n;
    const key = Object.keys(TABS).find((k) => TABS[k] === x.status);
    if (key) counts[key] = x.n;
  }
  const financiers = all(`SELECT DISTINCT financier_name f FROM clients WHERE company_id = ? AND financier_name IS NOT NULL AND financier_name != '' ORDER BY 1`, req.user.company_id).map((x) => x.f);
  res.json({ items: decorate(req, rows), total, page, pageSize, counts, financiers, finance: financeAccess(req.user) });
}));

r.get('/export', requirePerm('clients', 'export'), h((req, res) => {
  const w = listWhere(req);
  const rows = decorate(req, all(`${SELECT} WHERE ${w.sql} ORDER BY COALESCE(c.token_date, c.created_at) DESC`, ...w.params));
  const fa = financeAccess(req.user);
  const cols = [
    { label: 'Client', key: 'name' }, { label: 'Mobile', key: 'mobile' }, { label: 'Email', key: 'email' }, { label: 'Project', key: 'project_name' }, { label: 'Unit', key: 'unit_label' },
    { label: 'Deal value', key: 'deal_value' }, { label: 'Token amount', key: 'token_amount' }, { label: 'Token date', key: 'token_date' },
    ...(fa.view ? [{ label: 'Net payable', key: 'net_payable' }, { label: 'Received', key: 'received' }, { label: 'Pending', key: 'pending' }, { label: 'Overdue', key: 'overdue' }] : []),
    { label: 'Status', key: 'status' }, { label: 'Agreement', key: 'agreement_status' }, { label: 'Registry date', key: 'registry_date' },
    { label: 'Primary assignee', key: 'assignee_name' }, { label: 'Second assignee', key: 'second_assignee_name' }, { label: 'Financier', key: 'financier_name' },
  ];
  insert('data_logs', { company_id: req.user.company_id, kind: 'export', module: 'clients', records: rows.length, file_name: 'clients.csv', by_name: req.user.name });
  audit(req, 'export', 'clients', null, { records: rows.length });
  sendCsv(res, `clients-${today()}.csv`, toCsv(rows, cols));
}));

// ---------- single client ----------
function loadClient(req, id = req.params.id) {
  const c = get(`${SELECT} WHERE c.id = ? AND c.company_id = ? AND c.deleted_at IS NULL`, id, req.user.company_id);
  if (!c) throw notFound('Client not found');
  const ids = scopeUserIds(req.user);
  if (ids !== null && !ids.includes(c.assignee_id) && !ids.includes(c.second_assignee_id)) throw notFound('Client not found');
  return c;
}
function needFinance(req, level = 'view') {
  const fa = financeAccess(req.user);
  if (!fa[level]) throw forbidden(level === 'view' ? 'Finance details are visible only to roles granted in Settings → Finance access' : `You can't ${level} client finance`);
  return fa;
}
function logActivity(req, c, type, text) {
  if (!c.lead_id) return;
  insert('lead_activities', { company_id: c.company_id, lead_id: c.lead_id, type, text, by_user_id: req.user.id, by_name: req.user.name + (req.user.impersonator ? ` (via ${req.user.impersonator.name})` : '') });
}
function assigneesToNotify(req, c) {
  return [c.assignee_id, c.second_assignee_id].filter((x) => x && x !== req.user.id);
}

r.get('/:id', h((req, res) => {
  const c = loadClient(req);
  const fa = financeAccess(req.user);
  const unit = c.unit_id ? get('SELECT * FROM units WHERE id = ?', c.unit_id) : null;
  const lead = c.lead_id ? get('SELECT id, name, source, status, created_at FROM leads WHERE id = ?', c.lead_id) : null;
  const activities = c.lead_id ? all('SELECT * FROM lead_activities WHERE lead_id = ? ORDER BY created_at DESC, id DESC LIMIT 100', c.lead_id) : [];
  const history = c.lead_id ? all('SELECT * FROM lead_status_history WHERE lead_id = ? ORDER BY created_at DESC, id DESC', c.lead_id) : [];
  const out = {
    client: { ...c, other_charges: json(c.other_charges, []), code: `CL-${String(c.id).padStart(4, '0')}` },
    unit, lead, activities, history,
    access: {
      edit: can(req.user, 'clients', 'edit'), assign: can(req.user, 'clients', 'assign'), share: can(req.user, 'clients', 'share'),
      cancel: (can(req.user, 'clients', 'delete') || fa.edit) && c.status !== 'Cancelled', finance: fa,
    },
    statuses: companySettings(req.user.company_id).clientStatuses,
  };
  if (fa.view) {
    const s = financeSummary(c);
    out.finance = {
      ...s, chargesTotal: chargesTotal(c),
      instalments: clientInstalments(c.id),
      receipts: all(`SELECT r.*, i.label AS instalment_label, u.name AS by_name FROM receipts r LEFT JOIN instalments i ON i.id = r.instalment_id
        LEFT JOIN users u ON u.id = r.created_by WHERE r.client_id = ? ORDER BY r.date DESC, r.id DESC`, c.id),
    };
  }
  res.json(out);
}));

r.patch('/:id', requirePerm('clients', 'edit'), h((req, res) => {
  const c = loadClient(req);
  const b = req.body || {};
  const patch = {};
  for (const k of ['email', 'agreement_status', 'agreement_file', 'registry_date', 'hold_until', 'unit_label']) if (b[k] !== undefined) patch[k] = b[k] || null;
  if (b.name !== undefined) { if (!String(b.name).trim()) throw bad('Name is required'); patch.name = String(b.name).trim(); }
  if (b.status !== undefined && b.status !== c.status) {
    const statuses = companySettings(req.user.company_id).clientStatuses;
    if (!statuses.includes(b.status)) throw bad('Unknown client status');
    if (b.status === 'Cancelled') throw bad('Use “Cancel booking” to cancel with a reason and refund amount');
    if (c.status === 'Cancelled') throw bad('This booking is cancelled');
    patch.status = b.status;
    if (b.status === 'Registry done' && !b.registry_date && !c.registry_date) patch.registry_date = today();
    if (b.status === 'Registry done' && c.unit_id) run("UPDATE units SET status = 'Sold' WHERE id = ?", c.unit_id);
  }
  if (b.agreement_file && b.agreement_status === undefined && c.agreement_status !== 'Signed') patch.agreement_status = 'Signed';
  for (const k of ['assignee_id', 'second_assignee_id']) {
    if (b[k] === undefined) continue;
    const v = b[k] ? Number(b[k]) : null;
    if (v === c[k]) continue;
    if (!can(req.user, 'clients', 'assign')) throw forbidden('You cannot reassign clients');
    if (k === 'assignee_id' && !v) throw bad('A client needs a primary assignee');
    if (v) {
      const e = get("SELECT id, name FROM users WHERE id = ? AND company_id = ? AND status = 'Active' AND deleted_at IS NULL", v, req.user.company_id);
      if (!e) throw bad('Pick an active employee');
      if (!inScope(req.user, v)) throw forbidden('You can assign only within your own team');
    }
    patch[k] = v;
  }
  if (patch.assignee_id && patch.assignee_id === (patch.second_assignee_id ?? c.second_assignee_id)) throw bad('Primary and second assignee must be different people');
  if (!Object.keys(patch).length) return res.json({ ok: true });
  update('clients', c.id, patch);
  const changes = Object.keys(patch).map((k) => `${k.replace(/_id$/, '').replace(/_/g, ' ')}`).join(', ');
  if (patch.status) logActivity(req, c, 'status', `Client status: ${c.status} → ${patch.status}`);
  if (patch.agreement_file) logActivity(req, c, 'note', 'Agreement uploaded');
  for (const k of ['assignee_id', 'second_assignee_id']) {
    if (patch[k]) {
      logActivity(req, c, 'assign', `${k === 'assignee_id' ? 'Primary' : 'Second'} assignee: ${userName(patch[k])}`);
      if (patch[k] !== req.user.id) notify('company', patch[k], { companyId: c.company_id, type: 'lead_assigned', title: 'Client assigned to you', body: `${c.name} · ${c.unit_label || ''}`, link: `/clients/${c.id}` });
    }
  }
  audit(req, 'update', 'client', c.id, { before: Object.fromEntries(Object.keys(patch).map((k) => [k, c[k]])), after: patch });
  res.json({ ok: true, changed: changes });
}));

/** Booking cancellation: reason + refund; unit returns to Available. */
r.post('/:id/cancel', h((req, res) => {
  const c = loadClient(req);
  const fa = financeAccess(req.user);
  if (!can(req.user, 'clients', 'delete') && !fa.edit) throw forbidden('Only Admin, Director or finance editors can cancel a booking');
  if (c.status === 'Cancelled') throw bad('Already cancelled');
  const reason = String(req.body?.reason || '').trim();
  const refund = Number(req.body?.refund_amount);
  if (!reason) throw bad('Enter the cancellation reason');
  if (!(refund >= 0) || Number.isNaN(refund)) throw bad('Enter the refund amount (0 if none)');
  const s = financeSummary(c);
  if (refund > s.received) throw bad(`Refund can't be more than the ₹${s.received.toLocaleString('en-IN')} received`);
  update('clients', c.id, { status: 'Cancelled', cancel_reason: reason, refund_amount: refund });
  if (c.unit_id) run("UPDATE units SET status = 'Available' WHERE id = ?", c.unit_id);
  logActivity(req, c, 'status', `Booking cancelled — ${reason}. Refund ₹${refund.toLocaleString('en-IN')}`);
  notify('company', assigneesToNotify(req, c), { companyId: c.company_id, type: 'client_converted', title: 'Booking cancelled', body: `${c.name} · refund ₹${refund.toLocaleString('en-IN')}`, link: `/clients/${c.id}` });
  audit(req, 'cancel_booking', 'client', c.id, { reason, refund });
  res.json({ ok: true });
}));

// ---------- finance ----------
r.put('/:id/deal', h((req, res) => {
  const c = loadClient(req); needFinance(req, 'edit');
  const b = req.body || {};
  const deal = Number(b.deal_value); const discount = Number(b.discount || 0);
  if (!(deal > 0)) throw bad('Enter the deal value');
  if (discount < 0 || discount > deal) throw bad('Discount must be between 0 and the deal value');
  const charges = (Array.isArray(b.other_charges) ? b.other_charges : []).filter((x) => String(x.label || '').trim()).map((x) => {
    const amt = Number(x.amount); if (Number.isNaN(amt) || amt < 0) throw bad(`Enter a valid amount for ${x.label}`);
    return { label: String(x.label).trim(), amount: Math.round(amt) };
  });
  update('clients', c.id, { deal_value: Math.round(deal), discount: Math.round(discount), other_charges: charges, hold_until: b.hold_until !== undefined ? b.hold_until || null : undefined });
  logActivity(req, c, 'note', `Deal updated — net payable ₹${netPayable({ deal_value: deal, discount, other_charges: JSON.stringify(charges) }).toLocaleString('en-IN')}`);
  audit(req, 'update_deal', 'client', c.id, { before: { deal_value: c.deal_value, discount: c.discount, other_charges: json(c.other_charges, []) }, after: { deal_value: deal, discount, other_charges: charges } });
  res.json({ ok: true });
}));

r.put('/:id/financier', h((req, res) => {
  const c = loadClient(req); needFinance(req, 'edit');
  const b = req.body || {};
  const sanctioned = b.loan_sanctioned === '' || b.loan_sanctioned == null ? null : Number(b.loan_sanctioned);
  const disbursed = b.loan_disbursed === '' || b.loan_disbursed == null ? null : Number(b.loan_disbursed);
  if (sanctioned != null && sanctioned < 0) throw bad('Invalid sanctioned amount');
  if (disbursed != null && sanctioned != null && disbursed > sanctioned) throw bad("Disbursed can't exceed the sanctioned amount");
  const patch = { financier_name: String(b.financier_name || '').trim() || null, loan_sanctioned: sanctioned, loan_disbursed: disbursed, loan_officer: String(b.loan_officer || '').trim() || null };
  update('clients', c.id, patch);
  logActivity(req, c, 'note', patch.financier_name ? `Financier updated: ${patch.financier_name}` : 'Marked self-funded');
  audit(req, 'update_financier', 'client', c.id, { before: { financier_name: c.financier_name, loan_sanctioned: c.loan_sanctioned, loan_disbursed: c.loan_disbursed }, after: patch });
  res.json({ ok: true });
}));

function validInstalment(b) {
  const label = String(b.label || '').trim(); const amount = Math.round(Number(b.amount));
  if (!label) throw bad('Enter the milestone name');
  if (!b.due_date || !/^\d{4}-\d{2}-\d{2}$/.test(b.due_date)) throw bad('Enter the due date');
  if (!(amount > 0)) throw bad('Enter an amount greater than 0');
  return { label, amount, due_date: b.due_date };
}

r.post('/:id/instalments', h((req, res) => {
  const c = loadClient(req); needFinance(req, 'edit');
  if (c.status === 'Cancelled') throw bad('This booking is cancelled');
  const v = validInstalment(req.body || {});
  const sort = (get('SELECT MAX(sort) m FROM instalments WHERE client_id = ?', c.id)?.m ?? -1) + 1;
  const id = insert('instalments', { company_id: c.company_id, client_id: c.id, ...v, sort });
  audit(req, 'add_instalment', 'client', c.id, v);
  res.json({ id });
}));

/** Split the unscheduled balance (net payable − already scheduled) into N equal instalments. */
r.post('/:id/instalments/split', h((req, res) => {
  const c = loadClient(req); needFinance(req, 'edit');
  if (c.status === 'Cancelled') throw bad('This booking is cancelled');
  const n = Number(req.body?.count); const every = Number(req.body?.every_months || 1); const start = req.body?.start_date;
  const prefix = String(req.body?.label || 'Instalment').trim() || 'Instalment';
  if (!(n >= 1 && n <= 60)) throw bad('Number of instalments must be 1–60');
  if (!(every >= 1 && every <= 12)) throw bad('Gap must be 1–12 months');
  if (!start) throw bad('Pick the first due date');
  const scheduled = get('SELECT COALESCE(SUM(amount),0) s FROM instalments WHERE client_id = ?', c.id).s;
  const remaining = netPayable(c) - scheduled;
  if (remaining <= 0) throw bad('The full net payable is already scheduled. Edit or delete instalments first.');
  const each = Math.floor(remaining / n);
  let sort = (get('SELECT MAX(sort) m FROM instalments WHERE client_id = ?', c.id)?.m ?? -1) + 1;
  for (let k = 0; k < n; k++) {
    const amount = k === n - 1 ? remaining - each * (n - 1) : each;
    insert('instalments', { company_id: c.company_id, client_id: c.id, label: `${prefix} ${k + 1} of ${n}`, due_date: addMonths(start, k * every), amount, sort: sort++ });
  }
  audit(req, 'split_schedule', 'client', c.id, { count: n, remaining });
  res.json({ ok: true, amount: remaining });
}));

r.patch('/:id/instalments/:iid', h((req, res) => {
  const c = loadClient(req); needFinance(req, 'edit');
  const i = get('SELECT * FROM instalments WHERE id = ? AND client_id = ?', req.params.iid, c.id);
  if (!i) throw notFound('Instalment not found');
  const v = validInstalment({ ...i, ...req.body });
  const rec = get('SELECT COALESCE(SUM(amount),0) s FROM receipts WHERE instalment_id = ?', i.id).s;
  if (v.amount < rec) throw bad(`Amount can't be less than the ₹${rec.toLocaleString('en-IN')} already received`);
  update('instalments', i.id, v);
  audit(req, 'update_instalment', 'client', c.id, { before: { label: i.label, due_date: i.due_date, amount: i.amount }, after: v });
  res.json({ ok: true });
}));

r.delete('/:id/instalments/:iid', h((req, res) => {
  const c = loadClient(req); needFinance(req, 'edit');
  const i = get('SELECT * FROM instalments WHERE id = ? AND client_id = ?', req.params.iid, c.id);
  if (!i) throw notFound('Instalment not found');
  if (get('SELECT id FROM receipts WHERE instalment_id = ? LIMIT 1', i.id)) throw bad('Payments are recorded against this milestone. Delete those receipts first.');
  run('DELETE FROM instalments WHERE id = ?', i.id);
  audit(req, 'delete_instalment', 'client', c.id, { label: i.label, amount: i.amount });
  res.json({ ok: true });
}));

r.post('/:id/receipts', h((req, res) => {
  const c = loadClient(req); needFinance(req, 'edit');
  if (c.status === 'Cancelled') throw bad('This booking is cancelled');
  const b = req.body || {};
  const amount = Math.round(Number(b.amount));
  if (!(amount > 0)) throw bad('Enter the amount received');
  if (!b.date) throw bad('Enter the payment date');
  if (b.date > today()) throw bad("Payment date can't be in the future");
  if (!b.mode) throw bad('Pick the payment mode');
  let inst = null;
  if (b.instalment_id) {
    inst = get('SELECT * FROM instalments WHERE id = ? AND client_id = ?', b.instalment_id, c.id);
    if (!inst) throw bad('Milestone not found');
  }
  const id = insert('receipts', { company_id: c.company_id, client_id: c.id, instalment_id: inst?.id || null, date: b.date, amount, mode: b.mode, reference: b.reference || null, proof: b.proof || null, created_by: req.user.id });
  const s = financeSummary(c);
  if (s.pending <= 0 && ['Payment due', 'Agreement signed'].includes(c.status)) update('clients', c.id, { status: 'Fully paid' });
  const text = `Payment ₹${amount.toLocaleString('en-IN')} received${inst ? ` against ${inst.label}` : ''} via ${b.mode}`;
  logActivity(req, c, 'note', text);
  notify('company', assigneesToNotify(req, c), { companyId: c.company_id, type: 'payment_received', title: 'Payment received', body: `${c.name} · ₹${amount.toLocaleString('en-IN')}`, link: `/clients/${c.id}` });
  audit(req, 'record_payment', 'client', c.id, { receiptId: id, amount, instalment: inst?.label, mode: b.mode });
  res.json({ id, fullyPaid: s.pending <= 0 });
}));

r.delete('/:id/receipts/:rid', h((req, res) => {
  const c = loadClient(req); needFinance(req, 'edit');
  if (!['admin', 'director'].includes(req.user.base)) throw forbidden('Only Admin or Director can delete a receipt');
  const rc = get('SELECT * FROM receipts WHERE id = ? AND client_id = ?', req.params.rid, c.id);
  if (!rc) throw notFound('Receipt not found');
  run('DELETE FROM receipts WHERE id = ?', rc.id);
  logActivity(req, c, 'note', `Receipt of ₹${rc.amount.toLocaleString('en-IN')} dated ${rc.date} deleted`);
  audit(req, 'delete_receipt', 'client', c.id, rc);
  res.json({ ok: true });
}));

/** Log a reminder / share sent from the user's own WhatsApp or email (PRD §7.1). */
r.post('/:id/share', h((req, res) => {
  const c = loadClient(req);
  const { what = 'statement', channel = 'whatsapp', instalment_id } = req.body || {};
  if (what === 'reminder' || what === 'statement') needFinance(req, 'share');
  else if (!can(req.user, 'clients', 'share')) throw forbidden();
  const label = { reminder: 'Payment reminder', statement: 'Payment statement', agreement: 'Agreement', details: 'Client details' }[what] || 'Details';
  let detail = '';
  if (what === 'reminder' && instalment_id) {
    const i = clientInstalments(c.id).find((x) => x.id === Number(instalment_id));
    if (i) detail = ` · ${i.label} ₹${i.balance.toLocaleString('en-IN')}`;
  }
  logActivity(req, c, 'share', `${label} sent via ${channel === 'whatsapp' ? 'WhatsApp' : channel === 'email' ? 'email' : channel}${detail}`);
  audit(req, 'share', 'client', c.id, { what, channel });
  res.json({ ok: true });
}));

r.post('/:id/note', requirePerm('clients', 'edit'), h((req, res) => {
  const c = loadClient(req);
  const text = String(req.body?.text || '').trim();
  if (!text) throw bad('Write a note');
  logActivity(req, c, req.body?.type === 'call' ? 'call' : 'note', text);
  res.json({ ok: true });
}));

export { nowIso };
export default r;
