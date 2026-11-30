// Employees (PRD §6.3, §3 rules): list, add/edit, deactivate with forced reassignment, soft delete, detail tabs.
import { Router } from 'express';
import {
  h, bad, forbidden, notFound, requirePerm, audit, notify, assertWithinLimit, toCsv, sendCsv, paginate,
  normMobile, digits, all, get, run, insert, update, nowIso,
} from '../lib/common.js';
import { scopeUserIds, BASE_ROLES } from '../lib/rbac.js';
import { tx as db_tx } from '../db.js';
import { idsIn, employee, istNow, monthRange, activeEmployees } from '../lib/people-util.js';

const r = Router();
const OPEN_LEAD = "status NOT IN ('Token received','Lost')";
const OPEN_CLIENT = "status NOT IN ('Cancelled','Registry done')";

function scopeIds(user) {
  if (user.base === 'executive') return [user.id];
  return scopeUserIds(user);
}
function assertVisible(req, id) {
  const ids = scopeIds(req.user);
  if (ids !== null && !ids.includes(Number(id))) throw forbidden('This employee is outside your team');
}

function maskId(type, no) {
  const d = String(no || '').replace(/\s/g, '');
  if (!d) return null;
  if (/aadhaar/i.test(type || '') && /^\d{12}$/.test(d)) return `XXXX XXXX ${d.slice(-4)}`;
  return String(no).trim();
}

function nextCode(cid) {
  const rows = all('SELECT emp_code FROM users WHERE company_id = ? AND emp_code IS NOT NULL', cid);
  let prefix = 'EMP-'; let max = 0;
  for (const { emp_code: c } of rows) {
    const m = /^(.*?)(\d+)$/.exec(c || ''); if (!m) continue;
    const n = Number(m[2]); if (n >= max) { max = n; prefix = m[1]; }
  }
  return `${prefix}${String(max + 1).padStart(3, '0')}`;
}

const LIST_SQL = `SELECT u.id, u.emp_code, u.name, u.mobile, u.email, u.photo, u.joining_date, u.status, u.manager_id, u.role_id,
  r.name AS role, r.base, m.name AS manager_name, a.type AS today_type, a.check_in AS today_in, a.late AS today_late
  FROM users u JOIN roles r ON r.id = u.role_id LEFT JOIN users m ON m.id = u.manager_id
  LEFT JOIN attendance a ON a.user_id = u.id AND a.date = ?`;

function listWhere(req) {
  const q = req.query; const cid = req.user.company_id;
  const where = ['u.company_id = ?', 'u.deleted_at IS NULL']; const p = [cid];
  const sc = idsIn('u.id', scopeIds(req.user)); where.push(sc.sql); p.push(...sc.params);
  if (q.q) { where.push("(u.name LIKE ? OR u.emp_code LIKE ? OR replace(u.mobile,' ','') LIKE ? OR u.email LIKE ?)"); const l = `%${q.q}%`; p.push(l, l, `%${String(q.q).replace(/\s/g, '')}%`, l); }
  if (q.role_id) { where.push('u.role_id = ?'); p.push(q.role_id); }
  if (q.manager_id) { where.push('u.manager_id = ?'); p.push(q.manager_id); }
  if (q.joined_from) { where.push('u.joining_date >= ?'); p.push(q.joined_from); }
  if (q.joined_to) { where.push('u.joining_date <= ?'); p.push(q.joined_to); }
  if (q.today) {
    if (q.today === 'Not marked') where.push('a.id IS NULL');
    else if (q.today === 'Late') where.push('a.late = 1');
    else { where.push('a.type = ?'); p.push(q.today); }
  }
  const tab = q.tab || 'all';
  const tabs = {
    all: "u.status = 'Active'", managers: "u.status = 'Active' AND r.base IN ('manager','director')", tls: "u.status = 'Active' AND r.base = 'tl'",
    executives: "u.status = 'Active' AND r.base = 'executive'", backoffice: "u.status = 'Active' AND r.base IN ('hr','admin')", deactivated: "u.status != 'Active'",
  };
  const base = { where: [...where], p: [...p] };
  where.push(tabs[tab] || tabs.all);
  return { where, p, base, tabs };
}

r.get('/', requirePerm('employees'), h((req, res) => {
  const { date } = istNow();
  const { where, p, base, tabs } = listWhere(req);
  const { limit, offset, page, pageSize } = paginate(req);
  const total = get(`SELECT COUNT(*) n FROM users u JOIN roles r ON r.id = u.role_id LEFT JOIN attendance a ON a.user_id = u.id AND a.date = ? WHERE ${where.join(' AND ')}`, date, ...p).n;
  const items = all(`${LIST_SQL} WHERE ${where.join(' AND ')} ORDER BY u.status = 'Active' DESC, u.name LIMIT ? OFFSET ?`, date, ...p, limit, offset);
  const counts = {};
  for (const [k, cond] of Object.entries(tabs)) {
    counts[k] = get(`SELECT COUNT(*) n FROM users u JOIN roles r ON r.id = u.role_id LEFT JOIN attendance a ON a.user_id = u.id AND a.date = ? WHERE ${[...base.where, cond].join(' AND ')}`, date, ...base.p).n;
  }
  res.json({ items, total, page, pageSize, counts });
}));

r.get('/export', requirePerm('employees', 'export'), h((req, res) => {
  const { date } = istNow();
  const { where, p } = listWhere(req);
  const rows = all(`${LIST_SQL} WHERE ${where.join(' AND ')} ORDER BY u.name`, date, ...p);
  audit(req, 'export', 'employees', null, { records: rows.length });
  insert('data_logs', { company_id: req.user.company_id, kind: 'export', module: 'employees', records: rows.length, file_name: 'employees.csv', by_name: req.user.name });
  sendCsv(res, 'employees.csv', toCsv(rows, [
    { label: 'Employee ID', key: 'emp_code' }, { label: 'Name', key: 'name' }, { label: 'Role', key: 'role' }, { label: 'Reports to', key: 'manager_name' },
    { label: 'Mobile', key: 'mobile' }, { label: 'Email', key: 'email' }, { label: 'Joined', key: 'joining_date' }, { label: 'Status', key: 'status' },
    { label: 'Today', get: (x) => x.today_type || 'Not marked' },
  ]));
}));

r.get('/next-code', requirePerm('employees', 'add'), h((req, res) => res.json({ code: nextCode(req.user.company_id) })));

/** Org chart: active employees with manager ids (scoped). */
r.get('/org', requirePerm('employees'), h((req, res) => {
  const ids = scopeIds(req.user);
  res.json(activeEmployees(req.user.company_id).filter((e) => ids === null || ids.includes(e.id)));
}));

// ---------------- validation ----------------
function validate(req, body, existing) {
  const cid = req.user.company_id;
  const name = String(body.name ?? existing?.name ?? '').trim();
  if (!name) throw bad('Enter the full name');
  const mobile = normMobile(body.mobile ?? existing?.mobile);
  if (!mobile) throw bad('Enter a valid 10-digit mobile number');
  const dup = get("SELECT u.id, u.name, c.name AS company FROM users u JOIN companies c ON c.id = u.company_id WHERE replace(replace(u.mobile,' ',''),'+91','') = ? AND u.deleted_at IS NULL AND u.id != ?", digits(mobile), existing?.id || 0);
  if (dup) throw bad(dup.company && dup.company !== req.user.company?.name ? 'This mobile number is already used as a login on another account' : `This mobile number is already used by ${dup.name}`);
  const email = body.email !== undefined ? String(body.email || '').trim() || null : existing?.email;
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw bad('Enter a valid email');
  const roleId = Number(body.role_id ?? existing?.role_id);
  const role = get("SELECT * FROM roles WHERE id = ? AND company_id = ? AND status = 'Active'", roleId, cid);
  if (!role) throw bad('Choose a role');
  if (role.base === 'admin' && req.user.base !== 'admin') throw forbidden('Only an Admin can give the Admin role');
  if (existing && existing.base === 'admin' && req.user.base !== 'admin') throw forbidden('Only an Admin can edit another Admin');
  let managerId = body.manager_id !== undefined ? (body.manager_id ? Number(body.manager_id) : null) : existing?.manager_id ?? null;
  if (['admin', 'director'].includes(role.base)) {
    if (managerId) {
      const m = employee(cid, managerId); if (!m) throw bad('Reporting manager not found');
    }
  } else {
    if (!managerId) throw bad('Choose a reporting manager — every employee except Admin and Director reports to one person');
    const m = employee(cid, managerId);
    if (!m || m.status !== 'Active') throw bad('Reporting manager must be an active employee');
    if (!['admin', 'director', 'manager', 'tl'].includes(m.base)) throw bad('Reporting manager must be an Admin, Director, Manager or Team Leader');
  }
  if (existing && managerId) { // cycle check
    let cur = managerId; const seen = new Set();
    while (cur && !seen.has(cur)) {
      if (cur === existing.id) throw bad('That reporting line would create a loop — pick someone outside this employee’s own team');
      seen.add(cur); cur = get('SELECT manager_id FROM users WHERE id = ?', cur)?.manager_id;
    }
  }
  const code = String(body.emp_code ?? existing?.emp_code ?? '').trim() || nextCode(cid);
  const codeDup = get('SELECT id FROM users WHERE company_id = ? AND emp_code = ? AND deleted_at IS NULL AND id != ?', cid, code, existing?.id || 0);
  if (codeDup) throw bad(`Employee ID ${code} is already in use`);
  const f = (k) => (body[k] !== undefined ? (String(body[k] ?? '').trim() || null) : existing?.[k] ?? null);
  const idType = f('id_proof_type');
  const idNoRaw = body.id_proof_no !== undefined ? body.id_proof_no : undefined;
  return {
    role, data: {
      name, mobile, email, role_id: roleId, manager_id: managerId, emp_code: code,
      whatsapp: normMobile(body.whatsapp ?? existing?.whatsapp) || mobile,
      address: f('address'), dob: f('dob'), joining_date: f('joining_date') || existing?.joining_date || istNow().date, photo: f('photo'),
      id_proof_type: idType, id_proof_no: idNoRaw !== undefined ? maskId(idType, idNoRaw) : existing?.id_proof_no ?? null, id_proof_file: f('id_proof_file'),
      emergency_name: f('emergency_name'), emergency_relation: f('emergency_relation'), emergency_mobile: normMobile(body.emergency_mobile ?? existing?.emergency_mobile) || f('emergency_mobile'),
      bank_name: f('bank_name'), bank_account: f('bank_account'), bank_ifsc: f('bank_ifsc') ? String(f('bank_ifsc')).toUpperCase() : null,
      monthly_target: Math.max(0, Number(body.monthly_target ?? existing?.monthly_target ?? 0) || 0),
    },
  };
}

r.post('/', requirePerm('employees', 'add'), h((req, res) => {
  const cid = req.user.company_id;
  const { role, data } = validate(req, req.body || {});
  assertWithinLimit(cid, 'employees');
  if (role.base === 'director') assertWithinLimit(cid, 'directors');
  const id = insert('users', { ...data, company_id: cid, status: 'Active' });
  audit(req, 'create', 'user', id, { name: data.name, role: role.name });
  notify('company', id, { companyId: cid, type: 'welcome', title: `Welcome to ${req.user.company?.name}`, body: 'Log in with your mobile number and OTP', link: '/profile' });
  res.json({ id });
}));

r.put('/:id', requirePerm('employees', 'edit'), h((req, res) => {
  const cid = req.user.company_id;
  const ex = employee(cid, req.params.id); if (!ex) throw notFound('Employee not found');
  assertVisible(req, ex.id);
  if (req.user.impersonator && ex.id === req.user.id && (req.body.mobile || req.body.email)) throw forbidden('Login details cannot be changed while viewing as an employee');
  const { role, data } = validate(req, req.body || {}, ex);
  if (role.base === 'director' && ex.base !== 'director') assertWithinLimit(cid, 'directors');
  if (ex.id === req.user.id && role.id !== ex.role_id) throw bad('You cannot change your own role');
  const before = Object.fromEntries(Object.keys(data).map((k) => [k, ex[k]]));
  update('users', ex.id, data);
  const changed = Object.fromEntries(Object.keys(data).filter((k) => String(before[k] ?? '') !== String(data[k] ?? '')).map((k) => [k, { from: before[k], to: data[k] }]));
  audit(req, 'update', 'user', ex.id, changed);
  if (data.mobile !== ex.mobile) run('UPDATE sessions SET revoked = 1 WHERE user_type = ? AND user_id = ?', 'company', ex.id);
  res.json({ ok: true });
}));

/** Open work that must be reassigned before deactivation. */
function openWork(cid, id) {
  return {
    leads: get(`SELECT COUNT(*) n FROM leads WHERE company_id = ? AND assignee_id = ? AND deleted_at IS NULL AND ${OPEN_LEAD}`, cid, id).n,
    clients: get(`SELECT COUNT(*) n FROM clients WHERE company_id = ? AND (assignee_id = ? OR second_assignee_id = ?) AND deleted_at IS NULL AND ${OPEN_CLIENT}`, cid, id, id).n,
    reports: get("SELECT COUNT(*) n FROM users WHERE company_id = ? AND manager_id = ? AND deleted_at IS NULL AND status = 'Active'", cid, id).n,
  };
}
r.get('/:id/open-work', requirePerm('employees', 'edit'), h((req, res) => {
  const ex = employee(req.user.company_id, req.params.id); if (!ex) throw notFound('Employee not found');
  assertVisible(req, ex.id);
  res.json(openWork(req.user.company_id, ex.id));
}));

function reassignAndClose(req, ex, body, action) {
  const cid = req.user.company_id;
  if (ex.id === req.user.id) throw bad(`You cannot ${action} yourself`);
  if (ex.base === 'admin' && req.user.base !== 'admin') throw forbidden('Only an Admin can do this to another Admin');
  const work = openWork(cid, ex.id);
  const to = body.reassign_to ? employee(cid, body.reassign_to) : null;
  const newManager = body.new_manager_id ? employee(cid, body.new_manager_id) : null;
  if ((work.leads || work.clients) && !to) throw bad(`Reassign ${work.leads} open leads and ${work.clients} clients before you ${action} ${ex.name}`, { needsReassign: true, ...work });
  if (work.reports && !newManager) throw bad(`${work.reports} people report to ${ex.name}. Choose their new reporting manager.`, { needsManager: true, ...work });
  if (to) {
    if (to.id === ex.id || to.status !== 'Active') throw bad('Pick another active employee to take over the work');
    const ids = scopeUserIds(req.user);
    if (ids !== null && !ids.includes(to.id)) throw forbidden('You can only reassign within your own team');
  }
  if (newManager && (newManager.id === ex.id || !['admin', 'director', 'manager', 'tl'].includes(newManager.base))) throw bad('New reporting manager must be an active Admin, Director, Manager or TL');
  const now = nowIso();
  db_tx(() => {
    if (to) {
      const leads = all(`SELECT id FROM leads WHERE company_id = ? AND assignee_id = ? AND deleted_at IS NULL AND ${OPEN_LEAD}`, cid, ex.id);
      for (const l of leads) {
        run('UPDATE leads SET assignee_id = ?, updated_at = ? WHERE id = ?', to.id, now, l.id);
        insert('lead_activities', { company_id: cid, lead_id: l.id, type: 'assign', text: `Reassigned from ${ex.name} to ${to.name} (${action})`, by_user_id: req.user.id, by_name: req.user.name });
      }
      run(`UPDATE clients SET assignee_id = ? WHERE company_id = ? AND assignee_id = ? AND deleted_at IS NULL AND ${OPEN_CLIENT}`, to.id, cid, ex.id);
      run(`UPDATE clients SET second_assignee_id = ? WHERE company_id = ? AND second_assignee_id = ? AND deleted_at IS NULL AND ${OPEN_CLIENT}`, to.id, cid, ex.id);
      if (leads.length) notify('company', to.id, { companyId: cid, type: 'lead_assigned', title: `${leads.length} leads reassigned to you`, body: `Previously with ${ex.name}`, link: '/leads' });
    }
    if (newManager) run("UPDATE users SET manager_id = ? WHERE company_id = ? AND manager_id = ? AND deleted_at IS NULL", newManager.id, cid, ex.id);
    run('UPDATE sessions SET revoked = 1 WHERE user_type = ? AND user_id = ?', 'company', ex.id);
  });
  return { work, to };
}
r.post('/:id/deactivate', requirePerm('employees', 'edit'), h((req, res) => {
  const ex = employee(req.user.company_id, req.params.id); if (!ex) throw notFound('Employee not found');
  assertVisible(req, ex.id);
  if (ex.status !== 'Active') throw bad('Employee is already deactivated');
  const { work, to } = reassignAndClose(req, ex, req.body || {}, 'deactivate');
  update('users', ex.id, { status: 'Inactive' });
  audit(req, 'deactivate', 'user', ex.id, { reassignedTo: to?.name, ...work });
  res.json({ ok: true });
}));

r.post('/:id/activate', requirePerm('employees', 'edit'), h((req, res) => {
  const cid = req.user.company_id;
  const ex = employee(cid, req.params.id); if (!ex) throw notFound('Employee not found');
  if (ex.status === 'Active') throw bad('Employee is already active');
  assertWithinLimit(cid, 'employees', 0);
  update('users', ex.id, { status: 'Active' });
  audit(req, 'activate', 'user', ex.id);
  res.json({ ok: true });
}));

r.delete('/:id', requirePerm('employees', 'delete'), h((req, res) => {
  const ex = employee(req.user.company_id, req.params.id); if (!ex) throw notFound('Employee not found');
  assertVisible(req, ex.id);
  const { work, to } = reassignAndClose(req, ex, req.body || {}, 'delete');
  update('users', ex.id, { deleted_at: nowIso(), status: 'Inactive' });
  audit(req, 'delete', 'user', ex.id, { name: ex.name, reassignedTo: to?.name, ...work });
  res.json({ ok: true });
}));

// ---------------- detail ----------------
r.get('/:id', requirePerm('employees'), h((req, res) => {
  const cid = req.user.company_id;
  const e = get(`SELECT u.*, r.name AS role, r.base, m.name AS manager_name, mr.name AS manager_role FROM users u JOIN roles r ON r.id = u.role_id
    LEFT JOIN users m ON m.id = u.manager_id LEFT JOIN roles mr ON mr.id = m.role_id WHERE u.id = ? AND u.company_id = ? AND u.deleted_at IS NULL`, req.params.id, cid);
  if (!e) throw notFound('Employee not found');
  assertVisible(req, e.id);
  const { date } = istNow(); const month = date.slice(0, 7);
  const kpi = {
    leads: get('SELECT COUNT(*) n FROM leads WHERE company_id = ? AND assignee_id = ? AND deleted_at IS NULL', cid, e.id).n,
    followupsDue: get(`SELECT COUNT(*) n FROM leads WHERE company_id = ? AND assignee_id = ? AND deleted_at IS NULL AND ${OPEN_LEAD} AND date(next_followup) <= ?`, cid, e.id, date).n,
    calls: get("SELECT COUNT(*) n FROM lead_activities WHERE company_id = ? AND by_user_id = ? AND type = 'call' AND substr(created_at,1,7) = ?", cid, e.id, month).n,
    visits: get("SELECT COUNT(*) n FROM leads WHERE company_id = ? AND assignee_id = ? AND site_visit_status = 'Done' AND substr(site_visit_at,1,7) = ?", cid, e.id, month).n,
    sales: get("SELECT COUNT(*) n FROM clients WHERE company_id = ? AND assignee_id = ? AND status != 'Cancelled' AND substr(COALESCE(token_date, created_at),1,7) = ?", cid, e.id, month).n,
    clients: get('SELECT COUNT(*) n FROM clients WHERE company_id = ? AND (assignee_id = ? OR second_assignee_id = ?) AND deleted_at IS NULL', cid, e.id, e.id).n,
  };
  const today = get('SELECT * FROM attendance WHERE user_id = ? AND date = ?', e.id, date);
  const reports = all("SELECT u.id, u.name, r.name AS role FROM users u JOIN roles r ON r.id = u.role_id WHERE u.manager_id = ? AND u.deleted_at IS NULL AND u.status = 'Active' ORDER BY u.name", e.id);
  res.json({ employee: { ...e, bank_account: e.bank_account ? `XXXX${String(e.bank_account).slice(-4)}` : null, bank_account_full: ['admin', 'director'].includes(req.user.base) ? e.bank_account : undefined }, kpi, today, reports, baseLabel: BASE_ROLES[e.base] });
}));

r.get('/:id/performance', requirePerm('employees'), h((req, res) => {
  const cid = req.user.company_id; const id = Number(req.params.id);
  if (!employee(cid, id)) throw notFound('Employee not found');
  assertVisible(req, id);
  const target = get('SELECT monthly_target FROM users WHERE id = ?', id).monthly_target;
  const now = istNow().date; const out = [];
  for (let k = 5; k >= 0; k--) {
    const d = new Date(`${now.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - k);
    const m = d.toISOString().slice(0, 7);
    out.push({
      month: m,
      calls: get("SELECT COUNT(*) n FROM lead_activities WHERE company_id = ? AND by_user_id = ? AND type = 'call' AND substr(created_at,1,7) = ?", cid, id, m).n,
      visits: get("SELECT COUNT(*) n FROM leads WHERE company_id = ? AND assignee_id = ? AND site_visit_status = 'Done' AND substr(site_visit_at,1,7) = ?", cid, id, m).n,
      conversions: get("SELECT COUNT(*) n FROM clients WHERE company_id = ? AND assignee_id = ? AND substr(COALESCE(token_date, created_at),1,7) = ?", cid, id, m).n,
      value: get("SELECT COALESCE(SUM(deal_value),0) v FROM clients WHERE company_id = ? AND assignee_id = ? AND status != 'Cancelled' AND substr(COALESCE(token_date, created_at),1,7) = ?", cid, id, m).v,
      target,
    });
  }
  const byStatus = all('SELECT status, COUNT(*) n FROM leads WHERE company_id = ? AND assignee_id = ? AND deleted_at IS NULL GROUP BY status ORDER BY n DESC', cid, id);
  res.json({ months: out, byStatus, target });
}));

r.get('/:id/leads', requirePerm('employees'), h((req, res) => {
  const cid = req.user.company_id; assertVisible(req, req.params.id);
  const { limit, offset, page, pageSize } = paginate(req);
  const total = get('SELECT COUNT(*) n FROM leads WHERE company_id = ? AND assignee_id = ? AND deleted_at IS NULL', cid, req.params.id).n;
  const items = all('SELECT id, name, mobile, status, priority, next_followup, project_ids FROM leads WHERE company_id = ? AND assignee_id = ? AND deleted_at IS NULL ORDER BY (next_followup IS NULL), next_followup LIMIT ? OFFSET ?', cid, req.params.id, limit, offset);
  const projects = Object.fromEntries(all('SELECT id, name FROM projects WHERE company_id = ?', cid).map((p) => [p.id, p.name]));
  res.json({ items: items.map((l) => ({ ...l, projects: JSON.parse(l.project_ids || '[]').map((x) => projects[x]).filter(Boolean).join(', ') })), total, page, pageSize });
}));

r.get('/:id/clients', requirePerm('employees'), h((req, res) => {
  const cid = req.user.company_id; assertVisible(req, req.params.id);
  res.json(all(`SELECT c.id, c.name, c.mobile, c.unit_label, c.status, c.deal_value, p.name AS project, (c.second_assignee_id = ?) AS is_second
    FROM clients c LEFT JOIN projects p ON p.id = c.project_id WHERE c.company_id = ? AND (c.assignee_id = ? OR c.second_assignee_id = ?) AND c.deleted_at IS NULL ORDER BY c.id DESC`,
  req.params.id, cid, req.params.id, req.params.id));
}));

r.get('/:id/activity', requirePerm('employees'), h((req, res) => {
  const cid = req.user.company_id; assertVisible(req, req.params.id);
  res.json(all(`SELECT id, actor_name, impersonator_name, action, entity, entity_id, details, created_at FROM audit_logs
    WHERE company_id = ? AND (actor_id = ? AND actor_type = 'company' OR (entity = 'user' AND entity_id = ?)) ORDER BY id DESC LIMIT 100`, cid, req.params.id, req.params.id));
}));

export default r;
