// Company Settings (PRD §6.12): profile, roles & permissions, hierarchy reassignment, policies, status control,
// master data, finance access, notification control, links, templates, backup, security, audit log, recycle bin.
import { Router } from 'express';
import {
  h, bad, forbidden, notFound, audit, companySettings, saveCompanySettings, toCsv, sendCsv,
  all, get, run, insert, update, json, nowIso, addDays, today,
} from '../lib/common.js';
import { MODULES, ACTIONS, DEFAULT_PERMISSIONS, BASE_ROLES, permissionsFor, can } from '../lib/rbac.js';

const r = Router();
r.use((req, _res, next) => (can(req.user, 'settings', 'view') ? next() : next(forbidden('Your role does not have access to Settings'))));

const isAdmin = (u) => u.base === 'admin';
const canEdit = (u) => can(u, 'settings', 'edit');
const requireEdit = (req, _res, next) => (canEdit(req.user) ? next() : next(forbidden('You can view settings but not change them')));
const requireAdmin = (req, _res, next) => (isAdmin(req.user) ? next() : next(forbidden('Only the company Admin can change this')));

const SCOPE = { admin: 'Entire company', director: 'Entire company', manager: 'Own + team tree', tl: 'Own + own Executives', executive: 'Own records', hr: 'Granted modules' };

// Which settings keys each section may write (whitelist).
const SECTIONS = {
  attendance: ['attendancePolicy', 'attendanceTypes'],
  leave: ['leaveTypes', 'holidays', 'weekOffs', 'leaveApprovalChain'],
  status: ['leadStatuses', 'leadSubStatuses', 'clientStatuses', 'projectStatuses'],
  master: ['sources', 'unitTypes', 'expenseCategories', 'amenities', 'requestCategories', 'propertyTypes'],
  finance: ['financeAccess'],
  notifications: ['notificationControl', 'reminderDays'],
  links: ['links'],
  templates: ['messageTemplates'],
  backup: ['backup'],
  security: ['security'],
  masking: ['fieldMasking', 'hideAssigneeFor'],
};
const ADMIN_ONLY_SECTIONS = ['security'];

function validateSection(section, body) {
  const nonEmptyList = (arr, what) => {
    if (!Array.isArray(arr)) throw bad(`${what} must be a list`);
    const names = arr.map((x) => (typeof x === 'string' ? x : x?.name || x?.label || '').trim());
    if (names.some((n) => !n)) throw bad(`Every ${what} needs a name`);
    const dup = names.find((n, i) => names.findIndex((m) => m.toLowerCase() === n.toLowerCase()) !== i);
    if (dup) throw bad(`“${dup}” appears twice in ${what}`);
  };
  if (section === 'status') {
    if (body.leadStatuses) { nonEmptyList(body.leadStatuses, 'lead statuses'); if (body.leadStatuses.length < 2) throw bad('Keep at least two lead statuses'); }
    if (body.clientStatuses) nonEmptyList(body.clientStatuses, 'client statuses');
    if (body.projectStatuses) nonEmptyList(body.projectStatuses, 'project statuses');
    if (body.leadSubStatuses) nonEmptyList(body.leadSubStatuses, 'sub-statuses');
  }
  if (section === 'master') for (const k of SECTIONS.master) if (body[k]) nonEmptyList(body[k], k);
  if (section === 'leave' && body.leaveTypes) {
    nonEmptyList(body.leaveTypes, 'leave types');
    if (body.leaveTypes.some((t) => !(Number(t.quota) >= 0))) throw bad('Leave quotas must be 0 or more');
  }
  if (section === 'leave' && body.holidays) {
    if (body.holidays.some((x) => !/^\d{4}-\d{2}-\d{2}$/.test(x.date || '') || !String(x.name || '').trim())) throw bad('Each holiday needs a date and a name');
  }
  if (section === 'links' && body.links) {
    for (const l of body.links) {
      if (!String(l.label || '').trim()) throw bad('Every link needs a label');
      if (!/^https?:\/\/\S+\.\S+/.test(String(l.url || ''))) throw bad(`“${l.label}” needs a full URL starting with https://`);
    }
  }
  if (section === 'security' && body.security) {
    const t = Number(body.security.sessionTimeoutMin);
    if (!(t >= 5 && t <= 720)) throw bad('Session timeout must be between 5 and 720 minutes');
  }
  if (section === 'attendance' && body.attendancePolicy) {
    const p = body.attendancePolicy;
    if (p.geoFence && !(Number(p.geoFenceMeters) >= 20)) throw bad('Geo-fence radius must be at least 20 metres');
    for (const k of ['shiftStart', 'shiftEnd']) if (p[k] && !/^\d{2}:\d{2}$/.test(p[k])) throw bad('Shift times must look like 09:30');
  }
  if (section === 'backup' && body.backup) {
    if (!['Daily', 'Every 2 weeks', 'Monthly'].includes(body.backup.frequency)) throw bad('Pick a backup frequency');
  }
}

// ---------- read everything ----------
r.get('/', h((req, res) => {
  const c = get('SELECT id, name, owner_name, email, mobile, website, logo, address, city, map_url, gstin, pan, rera, poc_name, poc_mobile, poc_email, theme FROM companies WHERE id = ?', req.user.company_id);
  res.json({ settings: companySettings(req.user.company_id), company: c, canEdit: canEdit(req.user), isAdmin: isAdmin(req.user), modules: MODULES, actions: ACTIONS, baseRoles: BASE_ROLES });
}));

// ---------- company profile ----------
r.put('/company', requireAdmin, h((req, res) => {
  const b = req.body || {};
  const patch = {};
  for (const k of ['name', 'address', 'city', 'website', 'logo', 'poc_name', 'poc_mobile', 'poc_email', 'map_url']) if (b[k] !== undefined) patch[k] = typeof b[k] === 'string' ? b[k].trim() : b[k];
  if (patch.name !== undefined && !patch.name) throw bad('Display name is required');
  if (patch.poc_email && !/^\S+@\S+\.\S+$/.test(patch.poc_email)) throw bad('Enter a valid POC email');
  if (patch.poc_mobile && String(patch.poc_mobile).replace(/\D/g, '').length < 10) throw bad('Enter a valid POC mobile');
  if (patch.website && !/^https?:\/\//.test(patch.website)) throw bad('Website must start with https://');
  update('companies', req.user.company_id, patch);
  audit(req, 'update', 'company_profile', req.user.company_id, patch);
  res.json({ ok: true, company: get('SELECT * FROM companies WHERE id = ?', req.user.company_id) });
}));

// ---------- generic section save ----------
r.put('/section/:section', requireEdit, h((req, res) => {
  const section = req.params.section;
  const keys = SECTIONS[section];
  if (!keys) throw notFound('Unknown settings section');
  if (ADMIN_ONLY_SECTIONS.includes(section) && !isAdmin(req.user)) throw forbidden('Only the company Admin can change security settings');
  const body = req.body || {};
  validateSection(section, body);
  const patch = {};
  for (const k of keys) if (body[k] !== undefined) patch[k] = body[k];
  if (!Object.keys(patch).length) throw bad('Nothing to save');
  const before = companySettings(req.user.company_id);
  const after = saveCompanySettings(req.user.company_id, patch);
  audit(req, 'update_settings', 'settings', null, { section, before: Object.fromEntries(Object.keys(patch).map((k) => [k, before[k]])), after: patch });
  res.json({ ok: true, settings: after });
}));

// ---------- roles & permissions ----------
r.get('/roles', h((req, res) => {
  const roles = all(`SELECT r.*, (SELECT COUNT(*) FROM users u WHERE u.role_id = r.id AND u.deleted_at IS NULL) AS users
    FROM roles r WHERE r.company_id = ? ORDER BY r.is_default DESC, r.id`, req.user.company_id);
  const masking = companySettings(req.user.company_id).fieldMasking || {};
  res.json(roles.map((ro) => ({
    id: ro.id, name: ro.name, base: ro.base, baseLabel: BASE_ROLES[ro.base], is_default: !!ro.is_default, status: ro.status, users: ro.users,
    scope: SCOPE[ro.base], permissions: permissionsFor(ro), defaults: DEFAULT_PERMISSIONS[ro.base] || {}, maskMobile: !!masking[ro.id]?.mobile,
  })));
}));

r.post('/roles', requireAdmin, h((req, res) => {
  const { name, from_role_id } = req.body || {};
  const nm = String(name || '').trim();
  if (!nm) throw bad('Enter a role name');
  const src = get('SELECT * FROM roles WHERE id = ? AND company_id = ?', from_role_id, req.user.company_id);
  if (!src) throw bad('Pick a role to copy permissions from');
  if (src.base === 'admin') throw bad('Custom roles cannot be cloned from Admin');
  if (get('SELECT id FROM roles WHERE company_id = ? AND lower(name) = lower(?)', req.user.company_id, nm)) throw bad('A role with this name already exists');
  const id = insert('roles', { company_id: req.user.company_id, name: nm, base: src.base, permissions: permissionsFor(src), is_default: 0, status: 'Active' });
  audit(req, 'create', 'role', id, { name: nm, clonedFrom: src.name });
  res.json({ ok: true, id });
}));

r.put('/roles/:id', requireAdmin, h((req, res) => {
  const role = get('SELECT * FROM roles WHERE id = ? AND company_id = ?', req.params.id, req.user.company_id);
  if (!role) throw notFound('Role not found');
  const b = req.body || {};
  const patch = {};
  if (b.name !== undefined) {
    if (role.is_default) throw bad('Default role names cannot be changed');
    const nm = String(b.name).trim(); if (!nm) throw bad('Enter a role name');
    if (get('SELECT id FROM roles WHERE company_id = ? AND lower(name) = lower(?) AND id != ?', req.user.company_id, nm, role.id)) throw bad('A role with this name already exists');
    patch.name = nm;
  }
  if (b.permissions !== undefined) {
    if (role.base === 'admin') throw bad('Admin always has full access');
    const clean = {};
    for (const m of MODULES) clean[m] = Array.isArray(b.permissions[m]) ? b.permissions[m].filter((a) => ACTIONS.includes(a)) : [];
    // any action implies view
    for (const m of MODULES) if (clean[m].length && !clean[m].includes('view')) clean[m].unshift('view');
    patch.permissions = clean;
  }
  if (b.status !== undefined) {
    if (role.is_default) throw bad('Default roles cannot be deactivated');
    if (!['Active', 'Inactive'].includes(b.status)) throw bad('Invalid status');
    if (b.status === 'Inactive' && get('SELECT COUNT(*) n FROM users WHERE role_id = ? AND deleted_at IS NULL AND status = ?', role.id, 'Active').n > 0) {
      throw bad('Move active employees to another role before deactivating this one');
    }
    patch.status = b.status;
  }
  if (b.maskMobile !== undefined) {
    const s = companySettings(req.user.company_id);
    const fm = { ...(s.fieldMasking || {}) };
    fm[role.id] = { ...(fm[role.id] || {}), mobile: !!b.maskMobile };
    saveCompanySettings(req.user.company_id, { fieldMasking: fm });
  }
  if (Object.keys(patch).length) update('roles', role.id, patch);
  audit(req, 'permission_change', 'role', role.id, { name: role.name, ...b });
  res.json({ ok: true });
}));

r.post('/roles/:id/reset', requireAdmin, h((req, res) => {
  const role = get('SELECT * FROM roles WHERE id = ? AND company_id = ?', req.params.id, req.user.company_id);
  if (!role) throw notFound('Role not found');
  update('roles', role.id, { permissions: {} });
  audit(req, 'permission_reset', 'role', role.id, { name: role.name });
  res.json({ ok: true });
}));

// ---------- hierarchy: bulk reassignment ----------
r.get('/hierarchy', h((req, res) => {
  const cid = req.user.company_id;
  const emps = all(`SELECT u.id, u.name, u.emp_code, u.manager_id, u.status, u.photo, r.name AS role, r.base,
      (SELECT COUNT(*) FROM leads l WHERE l.assignee_id = u.id AND l.deleted_at IS NULL AND l.status NOT IN ('Token received','Lost')) AS open_leads,
      (SELECT COUNT(*) FROM clients c WHERE (c.assignee_id = u.id OR c.second_assignee_id = u.id) AND c.deleted_at IS NULL AND c.status != 'Cancelled') AS clients
    FROM users u JOIN roles r ON r.id = u.role_id WHERE u.company_id = ? AND u.deleted_at IS NULL ORDER BY u.name`, cid);
  res.json(emps);
}));

r.post('/reassign', requireEdit, h((req, res) => {
  const { from_user_id, to_user_id, leads = true, clients = true, openOnly = true } = req.body || {};
  const cid = req.user.company_id;
  const from = get('SELECT id, name FROM users WHERE id = ? AND company_id = ?', from_user_id, cid);
  const to = get("SELECT id, name, status FROM users WHERE id = ? AND company_id = ? AND deleted_at IS NULL", to_user_id, cid);
  if (!from) throw bad('Pick the employee to move work from');
  if (!to) throw bad('Pick the employee to move work to');
  if (to.status !== 'Active') throw bad(`${to.name} is not active`);
  if (from.id === to.id) throw bad('Pick two different employees');
  let nLeads = 0; let nClients = 0;
  if (leads) {
    const ids = all(`SELECT id FROM leads WHERE company_id = ? AND assignee_id = ? AND deleted_at IS NULL ${openOnly ? "AND status NOT IN ('Token received','Lost')" : ''}`, cid, from.id).map((x) => x.id);
    for (const id of ids) {
      run('UPDATE leads SET assignee_id = ?, updated_at = ? WHERE id = ?', to.id, nowIso(), id);
      insert('lead_activities', { company_id: cid, lead_id: id, type: 'assign', text: `Reassigned from ${from.name} to ${to.name} (bulk)`, by_user_id: req.user.id, by_name: req.user.name });
    }
    nLeads = ids.length;
  }
  if (clients) {
    nClients = Number(run("UPDATE clients SET assignee_id = ? WHERE company_id = ? AND assignee_id = ? AND deleted_at IS NULL AND status != 'Cancelled'", to.id, cid, from.id).changes)
      + Number(run("UPDATE clients SET second_assignee_id = ? WHERE company_id = ? AND second_assignee_id = ? AND deleted_at IS NULL AND status != 'Cancelled'", to.id, cid, from.id).changes);
  }
  if (nLeads || nClients) {
    insert('notifications', { user_type: 'company', user_id: to.id, company_id: cid, type: 'lead_assigned', title: 'Work reassigned to you', body: `${nLeads} leads and ${nClients} clients from ${from.name}`, link: '/leads' });
  }
  audit(req, 'bulk_reassign', 'user', from.id, { to: to.name, leads: nLeads, clients: nClients });
  res.json({ ok: true, leads: nLeads, clients: nClients });
}));

// ---------- audit log ----------
r.get('/audit', h((req, res) => {
  if (!['admin', 'director'].includes(req.user.base)) throw forbidden('Only Admin and Director can view the audit log');
  const where = ['company_id = ?']; const p = [req.user.company_id];
  if (req.query.action) { where.push('action = ?'); p.push(req.query.action); }
  if (req.query.entity) { where.push('entity = ?'); p.push(req.query.entity); }
  if (req.query.actor) { where.push('actor_id = ?'); p.push(Number(req.query.actor)); }
  if (req.query.from) { where.push('date(created_at) >= ?'); p.push(req.query.from); }
  if (req.query.to) { where.push('date(created_at) <= ?'); p.push(req.query.to); }
  if (req.query.q) { where.push('(actor_name LIKE ? OR details LIKE ? OR impersonator_name LIKE ?)'); const l = `%${req.query.q}%`; p.push(l, l, l); }
  const size = Math.min(100, Number(req.query.pageSize) || 25); const page = Math.max(1, Number(req.query.page) || 1);
  const total = get(`SELECT COUNT(*) n FROM audit_logs WHERE ${where.join(' AND ')}`, ...p).n;
  const items = all(`SELECT * FROM audit_logs WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ? OFFSET ?`, ...p, size, (page - 1) * size);
  const actions = all('SELECT DISTINCT action FROM audit_logs WHERE company_id = ? ORDER BY action', req.user.company_id).map((x) => x.action);
  const entities = all('SELECT DISTINCT entity FROM audit_logs WHERE company_id = ? AND entity IS NOT NULL ORDER BY entity', req.user.company_id).map((x) => x.entity);
  res.json({ items, total, page, pageSize: size, actions, entities });
}));

// ---------- data export & backup ----------
r.get('/data-logs', h((req, res) => {
  res.json(all('SELECT * FROM data_logs WHERE company_id = ? ORDER BY id DESC LIMIT 50', req.user.company_id));
}));

function backupCsv(cid, kind) {
  if (kind === 'leads') {
    const rows = all(`SELECT l.*, u.name AS assignee FROM leads l LEFT JOIN users u ON u.id = l.assignee_id WHERE l.company_id = ? AND l.deleted_at IS NULL ORDER BY l.id`, cid);
    const projects = Object.fromEntries(all('SELECT id, name FROM projects WHERE company_id = ?', cid).map((p) => [p.id, p.name]));
    return { rows: rows.length, csv: toCsv(rows, [
      { label: 'Lead ID', key: 'id' }, { label: 'Name', key: 'name' }, { label: 'Mobile', key: 'mobile' }, { label: 'Email', key: 'email' }, { label: 'City', key: 'city' },
      { label: 'Projects', get: (x) => json(x.project_ids, []).map((i) => projects[i]).filter(Boolean).join('; ') }, { label: 'Unit type', key: 'unit_type' },
      { label: 'Budget min', key: 'budget_min' }, { label: 'Budget max', key: 'budget_max' }, { label: 'Source', key: 'source' }, { label: 'Status', key: 'status' },
      { label: 'Priority', key: 'priority' }, { label: 'Assignee', key: 'assignee' }, { label: 'Next follow-up', key: 'next_followup' }, { label: 'Created', key: 'created_at' },
    ]) };
  }
  const rows = all(`SELECT c.*, p.name AS project, u.name AS assignee,
      (SELECT COALESCE(SUM(amount),0) FROM receipts WHERE client_id = c.id) AS received
    FROM clients c LEFT JOIN projects p ON p.id = c.project_id LEFT JOIN users u ON u.id = c.assignee_id WHERE c.company_id = ? AND c.deleted_at IS NULL ORDER BY c.id`, cid);
  return { rows: rows.length, csv: toCsv(rows, [
    { label: 'Client ID', key: 'id' }, { label: 'Name', key: 'name' }, { label: 'Mobile', key: 'mobile' }, { label: 'Project', key: 'project' }, { label: 'Unit', key: 'unit_label' },
    { label: 'Deal value', key: 'deal_value' }, { label: 'Token amount', key: 'token_amount' }, { label: 'Token date', key: 'token_date' }, { label: 'Received', key: 'received' },
    { label: 'Status', key: 'status' }, { label: 'Agreement', key: 'agreement_status' }, { label: 'Assignee', key: 'assignee' },
  ]) };
}

r.get('/backup/:kind', h((req, res) => {
  if (!['admin', 'director'].includes(req.user.base)) throw forbidden('Only Admin and Director can download backups');
  const kind = req.params.kind;
  if (!['leads', 'clients'].includes(kind)) throw notFound();
  const { rows, csv } = backupCsv(req.user.company_id, kind);
  insert('data_logs', { company_id: req.user.company_id, kind: 'export', module: `backup:${kind}`, records: rows, file_name: `${kind}-backup-${today()}.csv`, by_name: req.user.name });
  audit(req, 'export', kind, null, { records: rows, backup: true });
  sendCsv(res, `${kind}-backup-${today()}.csv`, csv);
}));

r.post('/backup/run', h((req, res) => {
  if (!['admin', 'director'].includes(req.user.base)) throw forbidden('Only Admin and Director can run backups');
  const s = companySettings(req.user.company_id);
  const lastRun = nowIso();
  saveCompanySettings(req.user.company_id, { backup: { ...(s.backup || {}), lastRun } });
  res.json({ ok: true, lastRun });
}));

// ---------- recycle bin (Admin) ----------
const BIN = {
  projects: { table: 'projects', label: (x) => x.name },
  leads: { table: 'leads', label: (x) => x.name || x.mobile },
  clients: { table: 'clients', label: (x) => x.name },
  employees: { table: 'users', label: (x) => `${x.name} (${x.emp_code || '—'})` },
};
r.get('/recycle', requireAdmin, h((req, res) => {
  const cid = req.user.company_id;
  const cutoff = addDays(today(), -30);
  // Items deleted more than 30 days ago drop out of the bin and can no longer be restored.
  const out = [];
  for (const [type, cfg] of Object.entries(BIN)) {
    for (const x of all(`SELECT * FROM ${cfg.table} WHERE company_id = ? AND deleted_at IS NOT NULL AND date(deleted_at) >= ? ORDER BY deleted_at DESC`, cid, cutoff)) {
      out.push({ type, id: x.id, label: cfg.label(x), deleted_at: x.deleted_at, purge_on: addDays(String(x.deleted_at).slice(0, 10), 30) });
    }
  }
  out.sort((a, b) => String(b.deleted_at).localeCompare(String(a.deleted_at)));
  res.json(out);
}));
r.post('/recycle/:type/:id/restore', requireAdmin, h((req, res) => {
  const cfg = BIN[req.params.type];
  if (!cfg) throw notFound();
  const x = get(`SELECT * FROM ${cfg.table} WHERE id = ? AND company_id = ? AND deleted_at IS NOT NULL`, req.params.id, req.user.company_id);
  if (!x) throw notFound('Item not found in the recycle bin');
  if (String(x.deleted_at).slice(0, 10) < addDays(today(), -30)) throw bad('Items are kept for 30 days only — this one can no longer be restored');
  if (req.params.type === 'leads') {
    const dup = get('SELECT id FROM leads WHERE company_id = ? AND deleted_at IS NULL AND replace(mobile,\' \',\'\') = replace(?,\' \',\'\') AND id != ?', req.user.company_id, x.mobile, x.id);
    if (dup) throw bad('Another active lead already uses this mobile number');
  }
  run(`UPDATE ${cfg.table} SET deleted_at = NULL WHERE id = ?`, x.id);
  audit(req, 'restore', req.params.type, x.id, { label: cfg.label(x) });
  res.json({ ok: true });
}));

export default r;
