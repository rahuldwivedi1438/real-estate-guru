// Leads — the core working screen (PRD §6.4, §7.1, §7.2, §7.4, §8).
import { Router } from 'express';
import { tx } from '../db.js';
import {
  h, bad, forbidden, notFound, requirePerm, audit, notify, companySettings, today, nowIso, addDays, toCsv, sendCsv,
  normMobile, digits, assertWithinLimit, paginate, all, get, insert, update, json,
} from '../lib/common.js';
import { can, scopeUserIds, inScope, BASE_ROLES } from '../lib/rbac.js';
import { convertLeadToClient } from '../lib/clientsvc.js';

const r = Router();
r.use(requirePerm('leads', 'view'));

const MAPPABLE = ['Open for sale', 'Pre-launch'];
const PRIORITIES = ['Hot', 'Warm', 'Cold'];
const WA_EDITORS = ['admin', 'director', 'manager'];
const SORTS = { created: 'l.created_at', updated: 'l.updated_at', followup: 'l.next_followup', name: 'l.name', budget: 'l.budget_max', status: 'l.status' };

/* ---------------- scope & helpers ---------------- */
function scopeWhere(user) {
  const ids = scopeUserIds(user);
  if (ids === null) return { sql: '1=1', params: [] };
  const inn = `l.assignee_id IN (${ids.map(() => '?').join(',')})`;
  if (user.base === 'manager') return { sql: `(${inn} OR l.assignee_id IS NULL)`, params: ids };
  return { sql: inn, params: ids };
}
function visible(user, lead) {
  const ids = scopeUserIds(user);
  if (ids === null) return true;
  if (lead.assignee_id == null) return user.base === 'manager';
  return ids.includes(lead.assignee_id);
}
function loadLead(req, id) {
  const l = get('SELECT * FROM leads WHERE id = ? AND company_id = ? AND deleted_at IS NULL', id, req.user.company_id);
  if (!l || !visible(req.user, l)) throw notFound('Lead not found or not in your data scope');
  return l;
}
const closedStatuses = (s) => s.leadStatuses.filter((x) => x.closes).map((x) => x.name);
const hideAssignee = (req) => (companySettings(req.user.company_id).hideAssigneeFor || []).includes(req.user.base);
/** "YYYY-MM-DDTHH:MM" | "YYYY-MM-DD HH:MM[:SS]" → "YYYY-MM-DD HH:MM:00" */
function dt(v) {
  if (!v) return null;
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(String(v));
  if (!m) throw bad('Invalid date / time');
  return `${m[1]} ${m[2] || '10'}:${m[3] || '00'}:00`;
}
function activity(req, leadId, type, text) {
  insert('lead_activities', { company_id: req.user.company_id, lead_id: leadId, type, text, by_user_id: req.user.id, by_name: req.user.impersonator ? `${req.user.name} (via ${req.user.impersonator.name})` : req.user.name });
}
function touch(id, extra = {}) { update('leads', id, { updated_at: nowIso(), last_activity: nowIso(), ...extra }); }
const intOrNull = (v) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Math.round(Number(v)));

function findDuplicate(companyId, mobile, exceptId = 0) {
  const d = digits(mobile);
  return get(`SELECT l.id, l.name, l.mobile, l.assignee_id, u.name AS assignee_name FROM leads l LEFT JOIN users u ON u.id = l.assignee_id
    WHERE l.company_id = ? AND l.deleted_at IS NULL AND l.id != ? AND replace(replace(l.mobile,' ',''),'+91','') = ?`, companyId, exceptId, d);
}

function checkProjects(companyId, ids, previous = []) {
  const list = [...new Set((ids || []).map(Number).filter(Boolean))];
  for (const pid of list) {
    const p = get('SELECT id, name, status FROM projects WHERE id = ? AND company_id = ? AND deleted_at IS NULL', pid, companyId);
    if (!p) throw bad('Project not found');
    if (!previous.includes(pid) && !MAPPABLE.includes(p.status)) throw bad(`${p.name} is ${p.status} — only Open for sale and Pre-launch projects can be mapped to leads`);
  }
  return list;
}

function assertAssignable(req, assigneeId) {
  if (!can(req.user, 'leads', 'assign')) throw forbidden('You cannot assign leads');
  if (assigneeId == null) return null;
  const u = get('SELECT u.id, u.name, u.status FROM users u WHERE u.id = ? AND u.company_id = ? AND u.deleted_at IS NULL', assigneeId, req.user.company_id);
  if (!u || u.status !== 'Active') throw bad('Pick an active employee');
  if (!inScope(req.user, u.id)) throw forbidden('You can assign leads only within your own team');
  return u;
}

/** Lead fields from a request body (create/update). */
function leadFields(req, b, existing) {
  const s = companySettings(req.user.company_id);
  const o = {};
  const str = (k, max = 200) => { if (b[k] !== undefined) o[k] = b[k] === null ? null : String(b[k]).trim().slice(0, max) || null; };
  ['name', 'email', 'address', 'city', 'unit_type', 'location_pref', 'purpose', 'timeline', 'source', 'campaign', 'sub_status'].forEach((k) => str(k));
  if (o.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(o.email)) throw bad('Enter a valid email');
  if (b.mobile !== undefined) { const m = normMobile(b.mobile); if (!m) throw bad('Enter a valid 10-digit mobile number'); o.mobile = m; }
  if (b.alt_mobile !== undefined) { o.alt_mobile = b.alt_mobile ? normMobile(b.alt_mobile) : null; if (b.alt_mobile && !o.alt_mobile) throw bad('Alternate number must have 10 digits'); }
  if (b.whatsapp !== undefined && b.whatsapp !== (existing?.whatsapp ?? undefined)) {
    if (existing && !WA_EDITORS.includes(req.user.base)) throw forbidden('Only Admin, Director or Manager can change the WhatsApp number');
    o.whatsapp = b.whatsapp ? normMobile(b.whatsapp) : null;
    if (b.whatsapp && !o.whatsapp) throw bad('WhatsApp number must have 10 digits');
  }
  if (b.budget_min !== undefined) o.budget_min = intOrNull(b.budget_min);
  if (b.budget_max !== undefined) o.budget_max = intOrNull(b.budget_max);
  if (o.budget_min && o.budget_max && o.budget_min > o.budget_max) throw bad('Budget “from” is more than “to”');
  if (b.priority !== undefined) { if (!PRIORITIES.includes(b.priority)) throw bad('Priority must be Hot, Warm or Cold'); o.priority = b.priority; }
  if (b.next_followup !== undefined) o.next_followup = dt(b.next_followup);
  if (b.project_ids !== undefined) o.project_ids = checkProjects(req.user.company_id, b.project_ids, json(existing?.project_ids, []));
  if (b.consent !== undefined) o.consent = b.consent ? 1 : 0;
  if (o.source && !s.sources.includes(o.source)) o.source = o.source; // free text allowed (imports)
  return o;
}

function decorate(req, rows) {
  const projects = Object.fromEntries(all('SELECT id, name FROM projects WHERE company_id = ?', req.user.company_id).map((p) => [p.id, p.name]));
  const hide = hideAssignee(req);
  return rows.map((l) => {
    const pids = json(l.project_ids, []);
    const o = { ...l, project_ids: pids, projects: pids.map((id) => projects[id]).filter(Boolean), code: `LD-${10000 + l.id}` };
    if (hide) { delete o.assignee_id; delete o.assignee_name; }
    return o;
  });
}

/* ---------------- list filters ---------------- */
function createdRange(preset, from, to) {
  const t = today(); const d = new Date(t + 'T00:00:00Z');
  const dow = (d.getUTCDay() + 6) % 7; // Monday start
  const ym = t.slice(0, 7);
  const lastMonth = (() => { const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)); return x.toISOString().slice(0, 7); })();
  switch (preset) {
    case 'today': return [t, t];
    case 'yesterday': return [addDays(t, -1), addDays(t, -1)];
    case 'week': return [addDays(t, -dow), t];
    case '7d': return [addDays(t, -6), t];
    case 'month': return [`${ym}-01`, t];
    case 'lastmonth': return [`${lastMonth}-01`, addDays(`${ym}-01`, -1)];
    case 'year': return [`${t.slice(0, 4)}-01-01`, t];
    case 'custom': return [from || '0000-01-01', to || '9999-12-31'];
    default: return null;
  }
}

function buildWhere(req, { skipTab = false } = {}) {
  const q = req.query; const s = companySettings(req.user.company_id);
  const sc = scopeWhere(req.user);
  const where = ['l.company_id = ?', 'l.deleted_at IS NULL', sc.sql]; const p = [req.user.company_id, ...sc.params];
  if (q.q) {
    const like = `%${String(q.q).trim()}%`; const dq = String(q.q).replace(/\D/g, '');
    where.push(`(l.name LIKE ? OR l.email LIKE ?${dq.length >= 3 ? " OR replace(l.mobile,' ','') LIKE ?" : ''})`); p.push(like, like); if (dq.length >= 3) p.push(`%${dq}%`);
  }
  const multi = (k) => String(q[k] || '').split(',').filter(Boolean);
  if (multi('status').length) { where.push(`l.status IN (${multi('status').map(() => '?').join(',')})`); p.push(...multi('status')); }
  if (multi('source').length) { where.push(`l.source IN (${multi('source').map(() => '?').join(',')})`); p.push(...multi('source')); }
  if (multi('priority').length) { where.push(`l.priority IN (${multi('priority').map(() => '?').join(',')})`); p.push(...multi('priority')); }
  if (q.project) { where.push("(',' || replace(replace(replace(l.project_ids,'[',''),']',''),' ','') || ',') LIKE ?"); p.push(`%,${Number(q.project)},%`); }
  if (q.assignee) {
    const a = multi('assignee'); const none = a.includes('none'); const ids = a.filter((x) => x !== 'none').map(Number);
    const parts = []; if (ids.length) { parts.push(`l.assignee_id IN (${ids.map(() => '?').join(',')})`); p.push(...ids); } if (none) parts.push('l.assignee_id IS NULL');
    if (parts.length) where.push(`(${parts.join(' OR ')})`);
  }
  const range = createdRange(q.created, q.from, q.to);
  if (range) { where.push('date(l.created_at) BETWEEN ? AND ?'); p.push(range[0], range[1]); }
  if (!skipTab && q.tab) { const t = tabSql(q.tab, s); where.push(t.sql); p.push(...t.params); }
  return { where: where.join(' AND '), params: p };
}
function tabSql(tab, s) {
  const closed = closedStatuses(s); const t = today();
  const open = closed.length ? `l.status NOT IN (${closed.map(() => '?').join(',')})` : '1=1';
  switch (tab) {
    case 'today': return { sql: `date(l.next_followup) = ? AND ${open}`, params: [t, ...closed] };
    case 'overdue': return { sql: `l.next_followup IS NOT NULL AND date(l.next_followup) < ? AND ${open}`, params: [t, ...closed] };
    case 'visited': return { sql: "l.site_visit_status = 'Done'", params: [] };
    case 'notvisited': return { sql: "(l.site_visit_status IS NULL OR l.site_visit_status != 'Done')", params: [] };
    case 'unassigned': return { sql: 'l.assignee_id IS NULL', params: [] };
    default: return { sql: '1=1', params: [] };
  }
}

const SELECT = `SELECT l.*, u.name AS assignee_name, u.photo AS assignee_photo FROM leads l LEFT JOIN users u ON u.id = l.assignee_id`;

r.get('/', h((req, res) => {
  const s = companySettings(req.user.company_id);
  const { limit, offset, page, pageSize } = paginate(req);
  const { where, params } = buildWhere(req);
  const sortCol = SORTS[req.query.sort] || 'l.updated_at';
  const dir = req.query.dir === 'asc' ? 'ASC' : 'DESC';
  const nulls = sortCol === 'l.next_followup' ? `${sortCol} IS NULL, ` : '';
  const total = get(`SELECT COUNT(*) n FROM leads l WHERE ${where}`, ...params).n;
  const rows = all(`${SELECT} WHERE ${where} ORDER BY ${nulls}${sortCol} ${dir}, l.id DESC LIMIT ? OFFSET ?`, ...params, limit, offset);
  const base = buildWhere(req, { skipTab: true });
  const counts = {};
  for (const t of ['all', 'today', 'overdue', 'visited', 'notvisited', 'unassigned']) {
    const ts = tabSql(t, s);
    counts[t] = get(`SELECT COUNT(*) n FROM leads l WHERE ${base.where} AND ${ts.sql}`, ...base.params, ...ts.params).n;
  }
  res.json({ items: decorate(req, rows), total, page, pageSize, counts, hideAssignee: hideAssignee(req) });
}));

r.get('/export', requirePerm('leads', 'export'), h((req, res) => {
  const { where, params } = buildWhere(req);
  const rows = decorate(req, all(`${SELECT} WHERE ${where} ORDER BY l.created_at DESC`, ...params));
  const hide = hideAssignee(req);
  const cols = [
    { label: 'Lead ID', key: 'code' }, { label: 'Name', key: 'name' }, { label: 'Mobile', key: 'mobile' }, { label: 'WhatsApp', key: 'whatsapp' },
    { label: 'Alternate number', key: 'alt_mobile' }, { label: 'Email', key: 'email' }, { label: 'City', key: 'city' }, { label: 'Address', key: 'address' },
    { label: 'Projects', get: (l) => l.projects.join('; ') }, { label: 'Unit type', key: 'unit_type' }, { label: 'Budget from', key: 'budget_min' }, { label: 'Budget to', key: 'budget_max' },
    { label: 'Purpose', key: 'purpose' }, { label: 'Timeline', key: 'timeline' }, { label: 'Source', key: 'source' }, { label: 'Campaign', key: 'campaign' },
    { label: 'Status', key: 'status' }, { label: 'Sub-status', key: 'sub_status' }, { label: 'Priority', key: 'priority' },
    ...(hide ? [] : [{ label: 'Assignee', key: 'assignee_name' }]),
    { label: 'Next follow-up', key: 'next_followup' }, { label: 'Site visit', key: 'site_visit_status' }, { label: 'Created', key: 'created_at' }, { label: 'Last activity', key: 'last_activity' },
  ];
  const name = `leads-${today()}.csv`;
  insert('data_logs', { company_id: req.user.company_id, kind: 'export', module: 'leads', records: rows.length, file_name: name, by_name: req.user.name });
  audit(req, 'export', 'leads', null, { records: rows.length, filters: req.query });
  sendCsv(res, name, toCsv(rows, cols));
}));

/** Duplicate check while typing a mobile number. */
r.get('/check-duplicate', h((req, res) => {
  if (digits(req.query.mobile).length !== 10) return res.json({ duplicate: null });
  const d = findDuplicate(req.user.company_id, req.query.mobile, Number(req.query.except) || 0);
  if (!d) return res.json({ duplicate: null });
  const canOpen = visible(req.user, d);
  res.json({ duplicate: { id: canOpen ? d.id : null, name: d.name, mobile: d.mobile, assignee_name: hideAssignee(req) ? null : d.assignee_name, canOpen } });
}));

r.post('/', requirePerm('leads', 'add'), h((req, res) => {
  const b = req.body || {};
  if (!b.mobile) throw bad('Mobile number is required');
  const o = leadFields(req, b, null);
  const dup = findDuplicate(req.user.company_id, o.mobile);
  if (dup) throw bad(`A lead with this mobile already exists${dup.name ? ` (${dup.name})` : ''}`, { duplicate: { id: visible(req.user, dup) ? dup.id : null, name: dup.name } });
  if (!o.whatsapp) o.whatsapp = o.mobile;
  if (b.whatsapp && !WA_EDITORS.includes(req.user.base)) o.whatsapp = o.mobile;
  assertWithinLimit(req.user.company_id, 'leads', 1);
  let assignee = null;
  if (b.assignee_id) assignee = assertAssignable(req, Number(b.assignee_id));
  else if (req.user.base === 'executive') assignee = { id: req.user.id, name: req.user.name };
  const id = tx(() => {
    const id = insert('leads', {
      company_id: req.user.company_id, ...o, status: 'New', priority: o.priority || 'Warm', project_ids: o.project_ids || [],
      assignee_id: assignee?.id ?? null, created_by: req.user.id, last_activity: nowIso(), created_at: nowIso(), updated_at: nowIso(),
    });
    activity(req, id, 'create', `Lead created${o.source ? ` from ${o.source}` : ''}`);
    if (assignee) activity(req, id, 'assign', `Assigned to ${assignee.name}`);
    if (o.next_followup) activity(req, id, 'followup', `Follow-up scheduled for ${o.next_followup.slice(0, 16)}`);
    return id;
  });
  if (assignee && assignee.id !== req.user.id) notify('company', assignee.id, { companyId: req.user.company_id, type: 'lead_assigned', title: 'New lead assigned', body: `${o.name || o.mobile}${o.source ? ` · ${o.source}` : ''}`, link: `/leads/${id}` });
  audit(req, 'create', 'lead', id);
  res.json({ id });
}));

r.get('/:id', h((req, res) => {
  const l = loadLead(req, req.params.id);
  const row = get(`${SELECT} WHERE l.id = ?`, l.id);
  const [lead] = decorate(req, [row]);
  const assignee = l.assignee_id ? get('SELECT id, name, manager_id FROM users WHERE id = ?', l.assignee_id) : null;
  const tl = assignee?.manager_id ? get('SELECT u.id, u.name, u.manager_id, r.base FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?', assignee.manager_id) : null;
  const mgr = tl?.manager_id ? get('SELECT id, name FROM users WHERE id = ?', tl.manager_id) : null;
  const creator = l.created_by ? get('SELECT name FROM users WHERE id = ?', l.created_by)?.name : null;
  const history = all('SELECT * FROM lead_status_history WHERE lead_id = ? ORDER BY id DESC', l.id);
  const activities = all('SELECT * FROM lead_activities WHERE lead_id = ? ORDER BY created_at DESC, id DESC', l.id);
  const client = get('SELECT id, status FROM clients WHERE lead_id = ? AND deleted_at IS NULL', l.id);
  const hide = hideAssignee(req);
  res.json({
    lead, history, activities, client, createdBy: creator,
    ownership: hide ? null : { assignee: assignee ? { id: assignee.id, name: assignee.name } : null, tl: tl ? { id: tl.id, name: tl.name, role: BASE_ROLES[tl.base] } : null, manager: mgr },
    canEditWhatsapp: WA_EDITORS.includes(req.user.base),
  });
}));

r.put('/:id', requirePerm('leads', 'edit'), h((req, res) => {
  const l = loadLead(req, req.params.id);
  const b = { ...(req.body || {}) };
  delete b.status; delete b.assignee_id;
  const o = leadFields(req, b, l);
  if (o.mobile && digits(o.mobile) !== digits(l.mobile)) {
    const dup = findDuplicate(req.user.company_id, o.mobile, l.id);
    if (dup) throw bad(`Another lead already has this mobile${dup.name ? ` (${dup.name})` : ''}`, { duplicate: { id: visible(req.user, dup) ? dup.id : null, name: dup.name } });
  }
  const changed = Object.keys(o).filter((k) => JSON.stringify(o[k]) !== JSON.stringify(k === 'project_ids' ? json(l.project_ids, []) : l[k]));
  if (!changed.length) return res.json({ ok: true });
  update('leads', l.id, { ...o, updated_at: nowIso(), last_activity: nowIso() });
  if (changed.includes('project_ids')) {
    const names = o.project_ids.map((pid) => get('SELECT name FROM projects WHERE id = ?', pid)?.name).filter(Boolean);
    activity(req, l.id, 'note', `Mapped projects: ${names.join(', ') || 'none'}`);
  }
  if (changed.includes('next_followup') && o.next_followup) activity(req, l.id, 'followup', `Follow-up scheduled for ${o.next_followup.slice(0, 16)}`);
  const other = changed.filter((k) => !['project_ids', 'next_followup'].includes(k));
  if (other.length) activity(req, l.id, 'note', `Updated ${other.map((k) => k.replace(/_/g, ' ')).join(', ')}`);
  audit(req, 'update', 'lead', l.id, { before: Object.fromEntries(changed.map((k) => [k, l[k]])), after: Object.fromEntries(changed.map((k) => [k, o[k]])) });
  res.json({ ok: true });
}));

r.delete('/:id', requirePerm('leads', 'delete'), h((req, res) => {
  const l = loadLead(req, req.params.id);
  update('leads', l.id, { deleted_at: nowIso() });
  audit(req, 'delete', 'lead', l.id, { name: l.name, mobile: l.mobile });
  res.json({ ok: true });
}));

/* ---------------- status ---------------- */
function changeStatus(req, l, b) {
  const s = companySettings(req.user.company_id);
  const def = s.leadStatuses.find((x) => x.name === b.status);
  if (!def) throw bad('Pick a valid status');
  const reason = String(b.reason || '').trim();
  if (!reason) throw bad('Enter the reason for this update');
  if (def.proofRequired && !b.proof && !b.token_proof) throw bad(`Proof is required for “${def.name}”`);
  const existingClient = get('SELECT id FROM clients WHERE lead_id = ? AND deleted_at IS NULL', l.id);
  if (existingClient && b.status !== 'Token received') throw bad('This lead is already a client. Manage the booking from the client page.');
  const patch = { status: def.name, sub_status: b.sub_status ? String(b.sub_status).trim() : null };
  if (def.name === 'Site visit scheduled') {
    if (!b.site_visit_at) throw bad('Enter the visit date and time');
    patch.site_visit_status = 'Scheduled'; patch.site_visit_at = dt(b.site_visit_at);
    if (!b.next_followup) patch.next_followup = patch.site_visit_at;
  }
  if (def.name === 'Site visit done') { patch.site_visit_status = 'Done'; patch.site_visit_at = b.site_visit_at ? dt(b.site_visit_at) : (l.site_visit_at || nowIso()); }
  if (b.next_followup) patch.next_followup = dt(b.next_followup);
  if (def.closes) patch.next_followup = null;
  if (b.project_id) {
    const pids = json(l.project_ids, []);
    if (!pids.includes(Number(b.project_id))) patch.project_ids = checkProjects(req.user.company_id, [...pids, Number(b.project_id)], pids);
  }
  let clientId = existingClient?.id || null;
  tx(() => {
    if (def.name === 'Token received' && !existingClient) {
      clientId = convertLeadToClient(req, { ...l, ...patch, project_ids: JSON.stringify(patch.project_ids || json(l.project_ids, [])) }, {
        token_amount: b.token_amount, token_date: b.token_date, token_proof: b.token_proof || b.proof, project_id: b.project_id, unit_id: b.unit_id || null,
        deal_value: b.deal_value, mode: b.mode, reference: b.reference,
      });
      patch.site_visit_status = l.site_visit_status || 'Done';
    }
    if (l.status !== def.name || (patch.sub_status && patch.sub_status !== l.sub_status)) {
      insert('lead_status_history', {
        company_id: l.company_id, lead_id: l.id, from_status: l.status, to_status: def.name, sub_status: patch.sub_status, reason, proof: b.proof || b.token_proof || null,
        by_user_id: req.user.id, by_name: req.user.name, impersonator_name: req.user.impersonator?.name || null,
      });
    }
    touch(l.id, patch);
    activity(req, l.id, 'status', `Status: ${l.status} → ${def.name}${patch.sub_status ? ` (${patch.sub_status})` : ''} — ${reason}`);
    if (def.name === 'Site visit scheduled') activity(req, l.id, 'visit', `Site visit scheduled for ${patch.site_visit_at.slice(0, 16)}`);
    if (b.next_followup && !def.closes) activity(req, l.id, 'followup', `Follow-up scheduled for ${patch.next_followup.slice(0, 16)}`);
  });
  audit(req, 'status_change', 'lead', l.id, { from: l.status, to: def.name, reason });
  return clientId;
}

r.post('/:id/status', requirePerm('leads', 'edit'), h((req, res) => {
  const l = loadLead(req, req.params.id);
  const clientId = changeStatus(req, l, req.body || {});
  res.json({ ok: true, clientId });
}));

/* ---------------- assign / follow-up / activity ---------------- */
function assignLead(req, l, assignee) {
  if (l.assignee_id === (assignee?.id ?? null)) return false;
  const prev = l.assignee_id ? get('SELECT name FROM users WHERE id = ?', l.assignee_id)?.name : null;
  touch(l.id, { assignee_id: assignee?.id ?? null });
  activity(req, l.id, 'assign', assignee ? `${prev ? `Reassigned from ${prev} to` : 'Assigned to'} ${assignee.name}` : `Unassigned from ${prev}`);
  if (assignee && assignee.id !== req.user.id) notify('company', assignee.id, { companyId: req.user.company_id, type: 'lead_assigned', title: 'New lead assigned', body: `${l.name || l.mobile}`, link: `/leads/${l.id}` });
  audit(req, 'assign', 'lead', l.id, { from: l.assignee_id, to: assignee?.id ?? null });
  return true;
}

r.post('/:id/assign', requirePerm('leads', 'assign'), h((req, res) => {
  const l = loadLead(req, req.params.id);
  const a = req.body?.assignee_id ? assertAssignable(req, Number(req.body.assignee_id)) : assertAssignable(req, null);
  tx(() => assignLead(req, l, a));
  res.json({ ok: true });
}));

r.post('/:id/followup', requirePerm('leads', 'edit'), h((req, res) => {
  const l = loadLead(req, req.params.id);
  const at = dt(req.body?.at);
  if (!at) throw bad('Pick the follow-up date and time');
  const note = String(req.body?.note || '').trim();
  touch(l.id, { next_followup: at });
  activity(req, l.id, 'followup', `Follow-up scheduled for ${at.slice(0, 16)}${note ? ` — ${note}` : ''}`);
  res.json({ ok: true });
}));

r.post('/:id/activity', requirePerm('leads', 'edit'), h((req, res) => {
  const l = loadLead(req, req.params.id);
  const type = req.body?.type;
  if (!['call', 'note', 'visit', 'whatsapp', 'email'].includes(type)) throw bad('Unknown activity type');
  const text = String(req.body?.text || '').trim();
  if (!text && type === 'note') throw bad('Write the note');
  const label = { call: 'Call logged', visit: 'Visit logged', whatsapp: 'WhatsApp message', email: 'Email sent', note: '' }[type];
  activity(req, l.id, type, type === 'note' ? text : `${label}${text ? ` — ${text}` : ''}`);
  touch(l.id);
  res.json({ ok: true });
}));

/* ---------------- share ---------------- */
function shareableItems(p) {
  const sh = json(p.shareable, {});
  const items = [];
  for (const m of json(p.media, [])) if (m.shareable) items.push({ key: `media:${m.name}`, label: m.kind === 'Document' ? m.name : m.kind, detail: m.name, url: m.url });
  if (sh.price !== false && (p.price_from || p.price_to || json(p.unit_types, []).length)) items.push({ key: 'price', label: 'Price range', detail: json(p.unit_types, []).map((u) => `${u.type}: ${u.price}`).join(', ') });
  if (sh.address !== false && (p.address || p.map_url)) items.push({ key: 'location', label: 'Location', detail: [p.address, p.map_url].filter(Boolean).join(' · '), url: p.map_url });
  if (sh.amenities !== false && json(p.amenities, []).length) items.push({ key: 'amenities', label: 'Amenities', detail: json(p.amenities, []).join(', ') });
  for (const lk of json(p.links, [])) if (lk.shareable !== false) items.push({ key: `link:${lk.label}`, label: lk.label, detail: lk.url, url: lk.url });
  return items;
}

r.get('/:id/share-options', requirePerm('leads', 'share'), h((req, res) => {
  const l = loadLead(req, req.params.id);
  const pids = json(l.project_ids, []);
  const projects = all('SELECT * FROM projects WHERE company_id = ? AND deleted_at IS NULL ORDER BY name', req.user.company_id)
    .filter((p) => pids.includes(p.id) || MAPPABLE.includes(p.status))
    .map((p) => ({ id: p.id, name: p.name, location: p.location || p.city, city: p.city, rera: p.rera, status: p.status, mapped: pids.includes(p.id), items: shareableItems(p) }));
  const s = companySettings(req.user.company_id);
  const company = get('SELECT name, rera FROM companies WHERE id = ?', req.user.company_id);
  res.json({ lead: { id: l.id, name: l.name, mobile: l.mobile, whatsapp: l.whatsapp, email: l.email }, projects, links: s.links || [], company: company?.name, companyRera: company?.rera, sender: req.user.name });
}));

r.post('/:id/share', requirePerm('leads', 'share'), h((req, res) => {
  const l = loadLead(req, req.params.id);
  const b = req.body || {};
  const channel = ['WhatsApp', 'Email', 'Copy', 'Other app'].includes(b.channel) ? b.channel : 'Other app';
  const parts = (b.projects || []).map((p) => `${p.name}${p.items?.length ? ` (${p.items.join(', ')})` : ''}`);
  if (b.links?.length) parts.push(b.links.join(', '));
  if (!parts.length) throw bad('Pick at least one item to share');
  activity(req, l.id, 'share', `Shared via ${channel}: ${parts.join('; ')}`);
  touch(l.id);
  audit(req, 'share', 'lead', l.id, { channel, projects: (b.projects || []).map((p) => p.id) });
  res.json({ ok: true });
}));

/* ---------------- bulk ---------------- */
r.post('/bulk', h((req, res) => {
  const b = req.body || {};
  const ids = [...new Set((b.ids || []).map(Number).filter(Boolean))];
  if (!ids.length) throw bad('Select at least one lead');
  if (ids.length > 1000) throw bad('Select at most 1,000 leads at a time');
  const leads = ids.map((id) => get('SELECT * FROM leads WHERE id = ? AND company_id = ? AND deleted_at IS NULL', id, req.user.company_id)).filter((l) => l && visible(req.user, l));
  if (!leads.length) throw notFound('None of the selected leads are in your data scope');
  let done = 0; const failed = [];
  if (b.action === 'assign') {
    const a = b.assignee_id ? assertAssignable(req, Number(b.assignee_id)) : assertAssignable(req, null);
    tx(() => { for (const l of leads) if (assignLead(req, l, a)) done++; });
  } else if (b.action === 'status') {
    if (!can(req.user, 'leads', 'edit')) throw forbidden();
    const def = companySettings(req.user.company_id).leadStatuses.find((x) => x.name === b.status);
    if (!def) throw bad('Pick a valid status');
    if (def.name === 'Token received') throw bad('Mark token received one lead at a time — it needs amount, date and proof');
    if (def.name === 'Site visit scheduled') throw bad('Schedule site visits one lead at a time');
    for (const l of leads) { try { changeStatus(req, l, b); done++; } catch (e) { failed.push({ id: l.id, name: l.name || l.mobile, error: e.message }); } }
  } else if (b.action === 'map') {
    if (!can(req.user, 'leads', 'edit')) throw forbidden();
    const add = checkProjects(req.user.company_id, b.project_ids || []);
    if (!add.length) throw bad('Pick at least one project');
    const names = add.map((pid) => get('SELECT name FROM projects WHERE id = ?', pid).name).join(', ');
    tx(() => {
      for (const l of leads) {
        const cur = json(l.project_ids, []); const next = [...new Set([...cur, ...add])];
        if (next.length !== cur.length) { touch(l.id, { project_ids: next }); activity(req, l.id, 'note', `Mapped projects: ${names}`); done++; }
      }
    });
  } else if (b.action === 'delete') {
    if (!can(req.user, 'leads', 'delete')) throw forbidden();
    tx(() => { for (const l of leads) { update('leads', l.id, { deleted_at: nowIso() }); done++; } });
    audit(req, 'bulk_delete', 'lead', null, { ids: leads.map((l) => l.id) });
  } else throw bad('Unknown bulk action');
  res.json({ ok: true, done, failed, skipped: ids.length - leads.length });
}));

/* ---------------- import ---------------- */
r.post('/import', requirePerm('leads', 'add'), h((req, res) => {
  const b = req.body || {};
  const rows = Array.isArray(b.rows) ? b.rows : [];
  if (!rows.length) throw bad('The file has no rows to import');
  if (rows.length > 20000) throw bad('Import at most 20,000 rows per file');
  const s = companySettings(req.user.company_id);
  const projects = all('SELECT id, name, status FROM projects WHERE company_id = ? AND deleted_at IS NULL', req.user.company_id);
  let rr = [];
  if (b.assign?.ids?.length) {
    if (!can(req.user, 'leads', 'assign')) throw forbidden('You cannot assign leads');
    rr = b.assign.ids.map((id) => assertAssignable(req, Number(id)));
  }
  const seen = new Set(); const errors = []; const duplicates = []; const valid = [];
  rows.forEach((raw, i) => {
    const rowNo = i + 2;
    try {
      const m = normMobile(raw.mobile);
      if (!m) throw new Error('Mobile number missing or not 10 digits');
      const d = digits(m);
      if (seen.has(d)) { duplicates.push({ row: rowNo, mobile: m, name: raw.name || '', reason: 'Repeated in this file' }); return; }
      seen.add(d);
      const ex = findDuplicate(req.user.company_id, m);
      if (ex) { duplicates.push({ row: rowNo, mobile: m, name: raw.name || '', reason: `Already exists${ex.name ? ` as ${ex.name}` : ''}` }); return; }
      const pids = [];
      for (const pn of String(raw.projects || '').split(/[;,]/).map((x) => x.trim()).filter(Boolean)) {
        const p = projects.find((x) => x.name.toLowerCase() === pn.toLowerCase());
        if (!p) throw new Error(`Project “${pn}” not found`);
        pids.push(p.id);
      }
      const prio = raw.priority ? PRIORITIES.find((x) => x.toLowerCase() === String(raw.priority).toLowerCase()) : 'Warm';
      if (!prio) throw new Error('Priority must be Hot, Warm or Cold');
      const email = String(raw.email || '').trim() || null;
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Invalid email');
      const num = (v) => { if (v === undefined || v === null || String(v).trim() === '') return null; const n = Number(String(v).replace(/[,₹\s]/g, '')); if (Number.isNaN(n)) throw new Error(`“${v}” is not a number`); return Math.round(n); };
      const status = raw.status && s.leadStatuses.find((x) => x.name.toLowerCase() === String(raw.status).toLowerCase() && x.name !== 'Token received')?.name;
      valid.push({
        name: String(raw.name || '').trim() || null, mobile: m, whatsapp: m, alt_mobile: normMobile(raw.alt_mobile) || null, email,
        city: String(raw.city || '').trim() || null, address: String(raw.address || '').trim() || null, project_ids: pids,
        unit_type: String(raw.unit_type || '').trim() || null, budget_min: num(raw.budget_min), budget_max: num(raw.budget_max),
        purpose: String(raw.purpose || '').trim() || null, timeline: String(raw.timeline || '').trim() || null,
        source: String(raw.source || '').trim() || b.defaultSource || 'Other', campaign: String(raw.campaign || '').trim() || null,
        priority: prio, status: status || 'New', next_followup: raw.next_followup ? dt(raw.next_followup) : null,
      });
    } catch (e) { errors.push({ row: rowNo, mobile: raw.mobile || '', name: raw.name || '', reason: e.message }); }
  });
  if (b.dryRun) return res.json({ valid: valid.length, duplicates, errors });
  if (valid.length) assertWithinLimit(req.user.company_id, 'leads', valid.length);
  const counts = {};
  tx(() => {
    valid.forEach((v, i) => {
      const a = rr.length ? rr[i % rr.length] : (req.user.base === 'executive' ? { id: req.user.id, name: req.user.name } : null);
      const id = insert('leads', { company_id: req.user.company_id, ...v, assignee_id: a?.id ?? null, created_by: req.user.id, created_at: nowIso(), updated_at: nowIso(), last_activity: nowIso() });
      activity(req, id, 'create', `Imported from ${b.fileName || 'file'}`);
      if (a) { activity(req, id, 'assign', `Assigned to ${a.name} (round-robin import)`); counts[a.id] = (counts[a.id] || 0) + 1; }
    });
    insert('data_logs', { company_id: req.user.company_id, kind: 'import', module: 'leads', records: valid.length, file_name: b.fileName || 'import.csv', by_name: req.user.name });
  });
  for (const [uid, n] of Object.entries(counts)) {
    if (Number(uid) !== req.user.id) notify('company', Number(uid), { companyId: req.user.company_id, type: 'lead_assigned', title: `${n} new lead${n > 1 ? 's' : ''} assigned`, body: `Imported from ${b.fileName || 'file'}`, link: '/leads' });
  }
  audit(req, 'import', 'leads', null, { created: valid.length, duplicates: duplicates.length, errors: errors.length, file: b.fileName });
  res.json({ created: valid.length, duplicates, errors });
}));

export default r;
