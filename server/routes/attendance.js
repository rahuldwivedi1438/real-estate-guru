// Attendance (PRD §6.7): self check-in/out with GPS / selfie per role policy, geo-fence, late marks,
// team & company day views, HR/Admin marking on behalf (logged), monthly report export.
import { Router } from 'express';
import { h, bad, forbidden, notFound, requirePerm, audit, companySettings, toCsv, sendCsv, all, get, insert, update, notify } from '../lib/common.js';
import { scopeUserIds, MARKS_ATTENDANCE, BASE_ROLES } from '../lib/rbac.js';
import { istNow, monthRange, eachDay, nonWorking, distanceM, idsIn, employee, activeEmployees } from '../lib/people-util.js';

const r = Router();
const TYPES_DEFAULT = ['Present', 'Absent', 'On leave', 'Half day', 'Week off', 'Holiday'];

function policyFor(settings, base) {
  const ap = settings.attendancePolicy || {};
  const mustMark = Array.isArray(ap.mustMark) ? ap.mustMark.includes(base) : MARKS_ATTENDANCE(base);
  const rule = ap[base] || { geo: true, selfie: false };
  return {
    mustMark, geo: !!rule.geo, selfie: !!rule.selfie, shiftStart: ap.shiftStart || '09:30', shiftEnd: ap.shiftEnd || '18:30',
    lateAfterMinutes: Number(ap.lateAfterMinutes ?? 15), geoFence: !!ap.geoFence, geoFenceMeters: Number(ap.geoFenceMeters || 200),
    office: { name: ap.officeName || 'Office', lat: ap.officeLat, lng: ap.officeLng },
  };
}
const toMin = (hhmm) => { const [a, b] = String(hhmm || '09:30').split(':').map(Number); return a * 60 + (b || 0); };

/** Who must mark (excludes Admin/Director unless policy says so). */
function markers(cid, settings) {
  return activeEmployees(cid).filter((e) => policyFor(settings, e.base).mustMark);
}
function scopeFor(user) {
  if (user.base === 'executive') return [user.id];
  return scopeUserIds(user);
}
const canMarkOthers = (user) => (user.permissions?.attendance || []).includes('edit');

function summarize(rows, days, settings, cid) {
  const s = { Present: 0, Late: 0, Absent: 0, 'On leave': 0, 'Half day': 0, 'Week off': 0, Holiday: 0, 'Not marked': 0 };
  const byDate = Object.fromEntries(rows.map((x) => [x.date, x]));
  const t = istNow().date;
  for (const d of days) {
    const row = byDate[d];
    if (row) { s[row.type] = (s[row.type] || 0) + 1; if (row.late) s.Late++; continue; }
    const nw = nonWorking(cid, d, settings);
    if (nw) s[nw]++; else if (d <= t) s['Not marked']++;
  }
  return s;
}

r.get('/me', h((req, res) => {
  const u = req.user; const cid = u.company_id; const settings = companySettings(cid);
  const { month, from, to } = monthRange(req.query.month);
  const rows = all('SELECT * FROM attendance WHERE user_id = ? AND date BETWEEN ? AND ? ORDER BY date', u.id, from, to);
  const now = istNow();
  const today = get('SELECT * FROM attendance WHERE user_id = ? AND date = ?', u.id, now.date) || null;
  const weekFrom = (() => { const d = new Date(`${now.date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); })();
  const week = eachDay(weekFrom, now.date).map((d) => ({ date: d, row: get('SELECT type, late FROM attendance WHERE user_id = ? AND date = ?', u.id, d) || null, nonWorking: nonWorking(cid, d, settings) }));
  res.json({
    month, rows, today, now: now.stamp, policy: policyFor(settings, u.base), week,
    holidays: settings.holidays || [], weekOffs: settings.weekOffs || [], summary: summarize(rows, eachDay(from, to), settings, cid),
  });
}));

function checkLocation(policy, body) {
  const lat = body.lat != null ? Number(body.lat) : null; const lng = body.lng != null ? Number(body.lng) : null;
  if (policy.geo && (lat == null || lng == null || Number.isNaN(lat) || Number.isNaN(lng))) throw bad('Location is required to mark attendance. Allow location access and try again.');
  if (policy.selfie && !body.selfie) throw bad('A selfie is required to mark attendance');
  let distance = null;
  if (lat != null && lng != null && policy.office.lat != null) {
    distance = distanceM(lat, lng, Number(policy.office.lat), Number(policy.office.lng));
    if (policy.geoFence && distance > policy.geoFenceMeters) throw bad(`You are ${distance.toLocaleString('en-IN')} m from ${policy.office.name}. Check-in is allowed within ${policy.geoFenceMeters} m.`, { distance });
  }
  return { lat, lng, distance };
}

r.post('/check-in', requirePerm('attendance', 'add'), h((req, res) => {
  const u = req.user; const cid = u.company_id; const settings = companySettings(cid);
  if (u.impersonator) throw forbidden('Attendance cannot be marked while viewing as an employee');
  const policy = policyFor(settings, u.base);
  const now = istNow();
  const existing = get('SELECT * FROM attendance WHERE user_id = ? AND date = ?', u.id, now.date);
  if (existing?.check_in) throw bad('You have already checked in today');
  if (existing && ['On leave', 'Holiday', 'Week off'].includes(existing.type)) throw bad(`Today is marked as ${existing.type}`);
  const { lat, lng, distance } = checkLocation(policy, req.body || {});
  const late = now.minutes > toMin(policy.shiftStart) + policy.lateAfterMinutes ? 1 : 0;
  const location = req.body.location || (distance != null ? `${policy.office.name} · ${distance < 1000 ? `${distance} m` : `${(distance / 1000).toFixed(1)} km`}` : lat != null ? `${lat.toFixed(4)}, ${lng.toFixed(4)}` : null);
  const data = { check_in: now.stamp, type: 'Present', lat, lng, location, selfie: req.body.selfie || null, late, marked_by: u.id, marked_by_name: u.name };
  if (existing) update('attendance', existing.id, data); else insert('attendance', { company_id: cid, user_id: u.id, date: now.date, ...data });
  audit(req, 'check_in', 'attendance', u.id, { late, distance });
  res.json({ ok: true, late, time: now.stamp, distance });
}));

r.post('/check-out', requirePerm('attendance', 'add'), h((req, res) => {
  const u = req.user; const settings = companySettings(u.company_id);
  if (u.impersonator) throw forbidden('Attendance cannot be marked while viewing as an employee');
  const now = istNow();
  const row = get('SELECT * FROM attendance WHERE user_id = ? AND date = ?', u.id, now.date);
  if (!row?.check_in) throw bad('Check in first');
  if (row.check_out) throw bad('You have already checked out today');
  const lat = req.body?.lat != null ? Number(req.body.lat) : null; const lng = req.body?.lng != null ? Number(req.body.lng) : null;
  const worked = (Date.parse(now.stamp.replace(' ', 'T')) - Date.parse(row.check_in.replace(' ', 'T'))) / 3600000;
  update('attendance', row.id, { check_out: now.stamp, type: row.type === 'Present' && worked < 4 ? 'Half day' : row.type });
  audit(req, 'check_out', 'attendance', u.id, { hours: Math.round(worked * 10) / 10, lat, lng });
  res.json({ ok: true, time: now.stamp, hours: Math.round(worked * 10) / 10 });
}));

/** Day view: everyone in scope with their row for the date. */
r.get('/day', requirePerm('attendance'), h((req, res) => {
  const u = req.user; const cid = u.company_id; const settings = companySettings(cid);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : istNow().date;
  const ids = scopeFor(u);
  const team = req.query.manager_id ? Number(req.query.manager_id) : null;
  let people = activeEmployees(cid).filter((e) => ids === null || ids.includes(e.id));
  if (team) { // a manager's subtree
    const kids = new Map(); for (const e of activeEmployees(cid)) { if (!kids.has(e.manager_id)) kids.set(e.manager_id, []); kids.get(e.manager_id).push(e.id); }
    const tree = new Set([team]); const st = [team];
    while (st.length) { const x = st.pop(); for (const c of kids.get(x) || []) { tree.add(c); st.push(c); } }
    people = people.filter((e) => tree.has(e.id));
  }
  const rows = Object.fromEntries(all('SELECT * FROM attendance WHERE company_id = ? AND date = ?', cid, date).map((x) => [x.user_id, x]));
  const managerNames = Object.fromEntries(activeEmployees(cid).map((e) => [e.id, e.name]));
  const nw = nonWorking(cid, date, settings);
  let items = people.map((e) => {
    const p = policyFor(settings, e.base); const row = rows[e.id] || null;
    const status = row ? (row.late && row.type === 'Present' ? 'Late' : row.type) : !p.mustMark ? 'Exempt' : nw || 'Not marked';
    return { user: { id: e.id, name: e.name, role: e.role_name, base: e.base, emp_code: e.emp_code, photo: e.photo, manager: managerNames[e.manager_id] || null }, row, status, exempt: !p.mustMark };
  });
  const counts = { Present: 0, Late: 0, Absent: 0, 'On leave': 0, 'Half day': 0, 'Not marked': 0, Exempt: 0, 'Week off': 0, Holiday: 0 };
  for (const i of items) { counts[i.status] = (counts[i.status] || 0) + 1; if (i.status === 'Late') counts.Present++; }
  if (req.query.status) items = items.filter((i) => (req.query.status === 'Present' ? ['Present', 'Late'].includes(i.status) : i.status === req.query.status));
  if (req.query.q) { const q = String(req.query.q).toLowerCase(); items = items.filter((i) => i.user.name.toLowerCase().includes(q) || String(i.user.emp_code || '').toLowerCase().includes(q)); }
  res.json({ date, nonWorking: nw, items, counts, canMark: canMarkOthers(u), types: settings.attendanceTypes || TYPES_DEFAULT });
}));

/** HR / Admin marks attendance on behalf of an employee (logged as marked by). */
r.post('/mark', requirePerm('attendance', 'edit'), h((req, res) => {
  const u = req.user; const cid = u.company_id; const settings = companySettings(cid);
  const { user_id, type } = req.body || {};
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.body?.date || '') ? req.body.date : istNow().date;
  if (date > istNow().date) throw bad('You cannot mark attendance for a future date');
  const e = employee(cid, user_id); if (!e) throw notFound('Employee not found');
  const ids = scopeFor(u); if (ids !== null && !ids.includes(e.id)) throw forbidden('This employee is outside your team');
  const types = settings.attendanceTypes || TYPES_DEFAULT;
  if (!types.includes(type)) throw bad('Choose a valid attendance type');
  const t = (hhmm) => (hhmm && /^\d{2}:\d{2}$/.test(hhmm) ? `${date} ${hhmm}:00` : null);
  const existing = get('SELECT * FROM attendance WHERE user_id = ? AND date = ?', e.id, date);
  const p = policyFor(settings, e.base);
  const inTime = t(req.body.check_in) || (['Present', 'Half day'].includes(type) ? existing?.check_in || (date === istNow().date ? istNow().stamp : `${date} ${p.shiftStart}:00`) : null);
  const late = type === 'Present' && inTime ? (toMin(inTime.slice(11, 16)) > toMin(p.shiftStart) + p.lateAfterMinutes ? 1 : 0) : 0;
  const data = {
    type, check_in: ['Present', 'Half day'].includes(type) ? inTime : null, check_out: ['Present', 'Half day'].includes(type) ? t(req.body.check_out) || existing?.check_out || null : null,
    late, location: req.body.location || existing?.location || (['Present', 'Half day'].includes(type) ? `Marked by ${BASE_ROLES[u.base]}` : null),
    marked_by: u.id, marked_by_name: `${u.name} (${BASE_ROLES[u.base]})`,
  };
  if (existing) update('attendance', existing.id, data); else insert('attendance', { company_id: cid, user_id: e.id, date, ...data });
  audit(req, 'mark_attendance', 'attendance', e.id, { date, type, before: existing?.type || null });
  if (e.id !== u.id) notify('company', e.id, { companyId: cid, type: 'attendance_marked', title: `Attendance marked: ${type}`, body: `${date} · by ${u.name}`, link: '/attendance' });
  res.json({ ok: true });
}));

/** Month calendar for one employee (self, team or all per scope). */
r.get('/user/:id', requirePerm('attendance'), h((req, res) => {
  const u = req.user; const cid = u.company_id; const settings = companySettings(cid);
  const e = employee(cid, req.params.id); if (!e) throw notFound('Employee not found');
  const ids = scopeFor(u);
  if (ids !== null && !ids.includes(e.id) && !(u.permissions?.employees || []).includes('view')) throw forbidden();
  if (ids !== null && !ids.includes(e.id)) throw forbidden('This employee is outside your team');
  const { month, from, to } = monthRange(req.query.month);
  const rows = all('SELECT * FROM attendance WHERE user_id = ? AND date BETWEEN ? AND ? ORDER BY date', e.id, from, to);
  res.json({ month, rows, summary: summarize(rows, eachDay(from, to), settings, cid), holidays: settings.holidays || [], weekOffs: settings.weekOffs || [], policy: policyFor(settings, e.base) });
}));

/** Monthly report (CSV): one row per employee, one column per day + totals. */
r.get('/report', requirePerm('attendance'), h((req, res) => {
  const u = req.user; const cid = u.company_id; const settings = companySettings(cid);
  if (u.base === 'executive') throw forbidden('Only managers and above can export team attendance');
  const { month, from, to } = monthRange(req.query.month);
  const days = eachDay(from, to);
  const ids = scopeFor(u);
  const people = markers(cid, settings).filter((e) => ids === null || ids.includes(e.id));
  const sc = idsIn('user_id', people.map((p) => p.id));
  const rows = all(`SELECT user_id, date, type, late FROM attendance WHERE company_id = ? AND date BETWEEN ? AND ? AND ${sc.sql}`, cid, from, to, ...sc.params);
  const map = new Map(rows.map((x) => [`${x.user_id}|${x.date}`, x]));
  const code = { Present: 'P', Absent: 'A', 'On leave': 'L', 'Half day': 'HD', 'Week off': 'WO', Holiday: 'H' };
  const out = people.map((p) => {
    const o = { id: p.emp_code, name: p.name, role: p.role_name };
    const s = { P: 0, A: 0, L: 0, HD: 0, late: 0 };
    for (const d of days) {
      const x = map.get(`${p.id}|${d}`);
      const v = x ? code[x.type] || x.type : nonWorking(cid, d, settings) ? code[nonWorking(cid, d, settings)] : '';
      o[d] = x?.late ? `${v}*` : v;
      if (x) { if (s[code[x.type]] !== undefined) s[code[x.type]]++; if (x.late) s.late++; }
    }
    return { ...o, ...s };
  });
  audit(req, 'export', 'attendance', null, { month, records: out.length });
  insert('data_logs', { company_id: cid, kind: 'export', module: 'attendance', records: out.length, file_name: `attendance-${month}.csv`, by_name: u.name });
  sendCsv(res, `attendance-${month}.csv`, toCsv(out, [
    { label: 'Employee ID', key: 'id' }, { label: 'Name', key: 'name' }, { label: 'Role', key: 'role' },
    ...days.map((d) => ({ label: d.slice(8), key: d })),
    { label: 'Present', key: 'P' }, { label: 'Half day', key: 'HD' }, { label: 'Leave', key: 'L' }, { label: 'Absent', key: 'A' }, { label: 'Late', key: 'late' },
  ]));
}));

export default r;
