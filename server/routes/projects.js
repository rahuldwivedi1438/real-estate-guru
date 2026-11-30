// Projects (sites) + unit inventory (PRD §6.2).
import { Router } from 'express';
import { tx } from '../db.js';
import {
  h, bad, notFound, requirePerm, audit, companySettings, toCsv, sendCsv, all, get, run, insert, update, json,
} from '../lib/common.js';
import { scopeUserIds } from '../lib/rbac.js';

const r = Router();
r.use(requirePerm('projects', 'view'));

const MAPPABLE = ['Open for sale', 'Pre-launch'];
const UNIT_STATUSES = ['Available', 'On hold', 'Booked', 'Sold'];

function shape(p) {
  return {
    ...p,
    property_types: json(p.property_types, []), unit_types: json(p.unit_types, []), amenities: json(p.amenities, []),
    links: json(p.links, []), media: json(p.media, []), shareable: json(p.shareable, {}),
  };
}
function load(req, id) {
  const p = get('SELECT * FROM projects WHERE id = ? AND company_id = ? AND deleted_at IS NULL', id, req.user.company_id);
  if (!p) throw notFound('Project not found');
  return p;
}
const intOrNull = (v) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Math.round(Number(v)));

function clean(body, req, isNew) {
  const s = companySettings(req.user.company_id);
  const o = {};
  const str = (k) => { if (body[k] !== undefined) o[k] = body[k] === null ? null : String(body[k]).trim() || null; };
  ['name', 'developer', 'rera', 'possession_date', 'address', 'city', 'location', 'map_url', 'land_area', 'plot_sizes', 'description'].forEach(str);
  ['towers', 'floors', 'total_units', 'price_from', 'price_to'].forEach((k) => { if (body[k] !== undefined) o[k] = intOrNull(body[k]); });
  if (body.status !== undefined) {
    if (!s.projectStatuses.includes(body.status)) throw bad('Pick a valid project status');
    o.status = body.status;
  }
  if (body.property_types !== undefined) {
    const t = (Array.isArray(body.property_types) ? body.property_types : [body.property_types]).filter(Boolean);
    if (!t.length) throw bad('Pick at least one property type');
    o.property_types = t;
  }
  if (body.unit_types !== undefined) {
    o.unit_types = (body.unit_types || []).filter((u) => u && String(u.type || '').trim()).map((u) => ({
      type: String(u.type).trim(), carpet: String(u.carpet || '').trim(), builtup: String(u.builtup || '').trim(), price: String(u.price || '').trim(), shareable: u.shareable !== false,
    }));
  }
  if (body.amenities !== undefined) o.amenities = [...new Set((body.amenities || []).map((a) => String(a).trim()).filter(Boolean))];
  if (body.links !== undefined) {
    o.links = (body.links || []).filter((l) => l && String(l.url || '').trim()).map((l) => ({ label: String(l.label || 'Link').trim(), url: String(l.url).trim(), shareable: l.shareable !== false }));
  }
  if (body.media !== undefined) {
    o.media = (body.media || []).filter((m) => m && m.url).map((m) => ({ kind: String(m.kind || 'Document'), name: String(m.name || 'file'), url: String(m.url), shareable: !!m.shareable }));
  }
  if (body.shareable !== undefined) o.shareable = body.shareable || {};
  if (isNew) {
    if (!o.name) throw bad('Enter the project name');
    if (!o.property_types) throw bad('Pick at least one property type');
    if (!o.address && !o.city) throw bad('Enter the location / address');
  } else if (o.name === null) throw bad('Project name cannot be empty');
  return o;
}

/** Unit counts by status per project. */
function unitCounts(companyId) {
  const rows = all('SELECT project_id, status, COUNT(*) n FROM units WHERE company_id = ? GROUP BY project_id, status', companyId);
  const out = {};
  for (const x of rows) { out[x.project_id] ||= { Available: 0, 'On hold': 0, Booked: 0, Sold: 0, total: 0 }; out[x.project_id][x.status] = x.n; out[x.project_id].total += x.n; }
  return out;
}
function leadCounts(companyId) {
  const out = {};
  for (const l of all("SELECT project_ids FROM leads WHERE company_id = ? AND deleted_at IS NULL", companyId)) {
    for (const pid of json(l.project_ids, [])) out[pid] = (out[pid] || 0) + 1;
  }
  return out;
}

function listQuery(req) {
  const q = req.query; const where = ['company_id = ?', 'deleted_at IS NULL']; const p = [req.user.company_id];
  if (q.q) { where.push('(name LIKE ? OR developer LIKE ? OR city LIKE ? OR location LIKE ? OR rera LIKE ?)'); const l = `%${q.q}%`; p.push(l, l, l, l, l); }
  if (q.status) { where.push('status = ?'); p.push(q.status); }
  if (q.type) { where.push('property_types LIKE ?'); p.push(`%"${q.type}"%`); }
  if (q.city) { where.push('(city = ? OR location = ?)'); p.push(q.city, q.city); }
  if (q.developer) { where.push('developer = ?'); p.push(q.developer); }
  return { where: where.join(' AND '), p };
}

r.get('/', h((req, res) => {
  const cid = req.user.company_id;
  const { where, p } = listQuery(req);
  const units = unitCounts(cid); const leads = leadCounts(cid);
  const items = all(`SELECT * FROM projects WHERE ${where} ORDER BY CASE status WHEN 'Open for sale' THEN 0 WHEN 'Pre-launch' THEN 1 ELSE 2 END, name`, ...p)
    .map((x) => ({ ...shape(x), units: units[x.id] || { Available: 0, 'On hold': 0, Booked: 0, Sold: 0, total: 0 }, leadCount: leads[x.id] || 0 }));
  const statusCounts = Object.fromEntries(all('SELECT status, COUNT(*) n FROM projects WHERE company_id = ? AND deleted_at IS NULL GROUP BY status', cid).map((x) => [x.status, x.n]));
  const facets = {
    cities: all("SELECT DISTINCT city FROM projects WHERE company_id = ? AND deleted_at IS NULL AND city IS NOT NULL ORDER BY city", cid).map((x) => x.city),
    developers: all("SELECT DISTINCT developer FROM projects WHERE company_id = ? AND deleted_at IS NULL AND developer IS NOT NULL ORDER BY developer", cid).map((x) => x.developer),
  };
  res.json({ items, statusCounts, total: Object.values(statusCounts).reduce((a, b) => a + b, 0), facets });
}));

r.get('/export', requirePerm('projects', 'export'), h((req, res) => {
  const { where, p } = listQuery(req);
  const units = unitCounts(req.user.company_id);
  const rows = all(`SELECT * FROM projects WHERE ${where} ORDER BY name`, ...p).map(shape);
  const csv = toCsv(rows, [
    { label: 'Name', key: 'name' }, { label: 'Developer', key: 'developer' }, { label: 'Property types', get: (x) => x.property_types.join('; ') },
    { label: 'Status', key: 'status' }, { label: 'RERA', key: 'rera' }, { label: 'Possession', key: 'possession_date' }, { label: 'City', key: 'city' },
    { label: 'Address', key: 'address' }, { label: 'Total units', key: 'total_units' },
    { label: 'Available', get: (x) => units[x.id]?.Available || 0 }, { label: 'Booked', get: (x) => units[x.id]?.Booked || 0 }, { label: 'Sold', get: (x) => units[x.id]?.Sold || 0 },
    { label: 'Unit types', get: (x) => x.unit_types.map((u) => `${u.type} ${u.price}`).join('; ') },
  ]);
  insert('data_logs', { company_id: req.user.company_id, kind: 'export', module: 'projects', records: rows.length, file_name: 'projects.csv', by_name: req.user.name });
  audit(req, 'export', 'projects', null, { records: rows.length });
  sendCsv(res, 'projects.csv', csv);
}));

r.get('/:id', h((req, res) => {
  const p = shape(load(req, req.params.id));
  const cid = req.user.company_id;
  const units = all('SELECT * FROM units WHERE project_id = ? AND company_id = ? ORDER BY id', p.id, cid);
  // mapped leads within the viewer's data scope
  const ids = scopeUserIds(req.user);
  const scope = ids === null ? { sql: '1=1', params: [] } : { sql: `l.assignee_id IN (${ids.map(() => '?').join(',')})`, params: ids };
  const allLeads = all(`SELECT l.id, l.name, l.mobile, l.status, l.priority, l.next_followup, l.project_ids, u.name AS assignee_name
    FROM leads l LEFT JOIN users u ON u.id = l.assignee_id WHERE l.company_id = ? AND l.deleted_at IS NULL AND l.project_ids LIKE ? AND ${scope.sql}
    ORDER BY l.updated_at DESC`, cid, `%${p.id}%`, ...scope.params).filter((l) => json(l.project_ids, []).includes(p.id));
  const clients = all(`SELECT c.id, c.name, c.mobile, c.unit_label, c.deal_value, c.status, u.name AS assignee_name FROM clients c LEFT JOIN users u ON u.id = c.assignee_id
    WHERE c.project_id = ? AND c.company_id = ? AND c.deleted_at IS NULL ORDER BY c.id DESC`, p.id, cid);
  const byStatus = Object.fromEntries(UNIT_STATUSES.map((s) => [s, units.filter((u) => u.status === s).length]));
  const booked = clients.filter((c) => c.status !== 'Cancelled');
  res.json({
    project: p, units, leads: allLeads.slice(0, 50), leadCount: allLeads.length, clients,
    summary: {
      units: byStatus, unitTotal: units.length, mappedLeads: allLeads.length, clients: booked.length,
      bookedValue: booked.reduce((a, c) => a + (c.deal_value || 0), 0),
      leadStatus: Object.entries(allLeads.reduce((a, l) => { a[l.status] = (a[l.status] || 0) + 1; return a; }, {})).map(([label, value]) => ({ label, value })),
    },
  });
}));

r.post('/', requirePerm('projects', 'add'), h((req, res) => {
  const o = clean(req.body || {}, req, true);
  const id = insert('projects', { company_id: req.user.company_id, status: 'Open for sale', ...o });
  audit(req, 'create', 'project', id, { name: o.name });
  res.json({ id });
}));

r.put('/:id', requirePerm('projects', 'edit'), h((req, res) => {
  const p = load(req, req.params.id);
  const o = clean(req.body || {}, req, false);
  update('projects', p.id, o);
  audit(req, 'update', 'project', p.id, { fields: Object.keys(o) });
  res.json({ ok: true });
}));

r.post('/:id/status', requirePerm('projects', 'edit'), h((req, res) => {
  const p = load(req, req.params.id);
  const s = companySettings(req.user.company_id);
  if (!s.projectStatuses.includes(req.body.status)) throw bad('Pick a valid project status');
  update('projects', p.id, { status: req.body.status });
  audit(req, 'status_change', 'project', p.id, { from: p.status, to: req.body.status });
  res.json({ ok: true });
}));

r.delete('/:id', requirePerm('projects', 'delete'), h((req, res) => {
  const p = load(req, req.params.id);
  const active = get("SELECT COUNT(*) n FROM clients WHERE project_id = ? AND deleted_at IS NULL AND status != 'Cancelled'", p.id).n;
  if (active) throw bad(`This project has ${active} active client booking${active > 1 ? 's' : ''}. Cancel or move them first.`);
  update('projects', p.id, { deleted_at: new Date().toISOString().replace('T', ' ').slice(0, 19) });
  audit(req, 'delete', 'project', p.id, { name: p.name });
  res.json({ ok: true });
}));

/* ---------------- Units ---------------- */
function unitBody(b) {
  const o = {};
  if (b.code !== undefined) { o.code = String(b.code || '').trim(); if (!o.code) throw bad('Enter the unit number'); }
  if (b.type !== undefined) o.type = String(b.type || '').trim() || null;
  if (b.area !== undefined) o.area = String(b.area || '').trim() || null;
  if (b.price !== undefined) o.price = intOrNull(b.price);
  if (b.status !== undefined) { if (!UNIT_STATUSES.includes(b.status)) throw bad('Invalid unit status'); o.status = b.status; }
  return o;
}

/** Add one unit, or bulk-generate: { prefix, from, to, type, area, price }. */
r.post('/:id/units', requirePerm('projects', 'edit'), h((req, res) => {
  const p = load(req, req.params.id);
  const b = req.body || {};
  const existing = new Set(all('SELECT code FROM units WHERE project_id = ?', p.id).map((u) => u.code.toLowerCase()));
  if (b.from !== undefined || b.to !== undefined) {
    const from = Number(b.from); const to = Number(b.to);
    if (!Number.isInteger(from) || !Number.isInteger(to) || to < from) throw bad('Enter a valid number range');
    if (to - from > 999) throw bad('Generate at most 1,000 units at a time');
    const base = unitBody({ type: b.type, area: b.area, price: b.price });
    let created = 0; let skipped = 0;
    tx(() => {
      for (let n = from; n <= to; n++) {
        const code = `${b.prefix || ''}${n}`;
        if (existing.has(code.toLowerCase())) { skipped++; continue; }
        insert('units', { company_id: p.company_id, project_id: p.id, code, status: 'Available', ...base }); created++;
      }
    });
    audit(req, 'units_generate', 'project', p.id, { created });
    return res.json({ created, skipped });
  }
  const o = unitBody({ ...b, code: b.code ?? '' });
  if (existing.has(o.code.toLowerCase())) throw bad(`Unit ${o.code} already exists in this project`);
  const id = insert('units', { company_id: p.company_id, project_id: p.id, status: 'Available', ...o });
  res.json({ id });
}));

r.put('/units/:uid', requirePerm('projects', 'edit'), h((req, res) => {
  const u = get('SELECT * FROM units WHERE id = ? AND company_id = ?', req.params.uid, req.user.company_id);
  if (!u) throw notFound('Unit not found');
  const o = unitBody(req.body || {});
  const client = get("SELECT id, name FROM clients WHERE unit_id = ? AND deleted_at IS NULL AND status != 'Cancelled'", u.id);
  if (o.status && client && ['Available', 'On hold'].includes(o.status)) throw bad(`Unit is booked by ${client.name}. Cancel the booking from the client page to release it.`);
  if (o.code && o.code.toLowerCase() !== u.code.toLowerCase() && get('SELECT id FROM units WHERE project_id = ? AND lower(code) = ? AND id != ?', u.project_id, o.code.toLowerCase(), u.id)) throw bad(`Unit ${o.code} already exists`);
  update('units', u.id, o);
  res.json({ ok: true });
}));

r.delete('/units/:uid', requirePerm('projects', 'edit'), h((req, res) => {
  const u = get('SELECT * FROM units WHERE id = ? AND company_id = ?', req.params.uid, req.user.company_id);
  if (!u) throw notFound('Unit not found');
  if (!['Available', 'On hold'].includes(u.status)) throw bad(`A ${u.status.toLowerCase()} unit cannot be deleted`);
  run('DELETE FROM units WHERE id = ?', u.id);
  res.json({ ok: true });
}));

export { MAPPABLE };
export default r;
