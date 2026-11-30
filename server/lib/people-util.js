// Helpers shared by the people modules (employees, attendance, leave, expenses, requests).
import { all, get } from '../db.js';
import { scopeUserIds } from './rbac.js';
import { companySettings } from './common.js';

/** Current date/time in IST (PRD §7.4: times in IST). */
export function istNow() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  const hh = parts.hour === '24' ? '00' : parts.hour;
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const time = `${hh}:${parts.minute}:${parts.second}`;
  return { date, time, stamp: `${date} ${time}`, minutes: Number(hh) * 60 + Number(parts.minute) };
}

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const weekday = (d) => WEEKDAYS[new Date(`${d}T00:00:00Z`).getUTCDay()];
export function eachDay(from, to) {
  const out = []; let d = new Date(`${from}T00:00:00Z`); const end = new Date(`${to}T00:00:00Z`);
  while (d <= end && out.length < 400) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
}
export function monthRange(month) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(month || '')) ? month : istNow().date.slice(0, 7);
  const [y, mo] = m.split('-').map(Number);
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return { month: m, from: `${m}-01`, to: `${m}-${String(last).padStart(2, '0')}` };
}

/** Is the date a week-off or a company holiday? */
export function nonWorking(companyId, date, settings = companySettings(companyId)) {
  if ((settings.weekOffs || []).includes(weekday(date))) return 'Week off';
  const hol = (settings.holidays || []).find((x) => x.date === date);
  return hol ? 'Holiday' : null;
}

/** Haversine distance in metres. */
export function distanceM(lat1, lng1, lat2, lng2) {
  const R = 6371000; const toR = (x) => (x * Math.PI) / 180;
  const dLat = toR(lat2 - lat1); const dLng = toR(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toR(lat1)) * Math.cos(toR(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}

/** IN (...) clause for a list of user ids (null = no restriction). */
export function idsIn(column, ids) {
  if (ids === null) return { sql: '1=1', params: [] };
  if (!ids.length) return { sql: '1=0', params: [] };
  return { sql: `${column} IN (${ids.map(() => '?').join(',')})`, params: ids };
}

/** Employee row with role base (company-scoped). */
export function employee(companyId, id) {
  return get(`SELECT u.*, r.base, r.name AS role_name FROM users u JOIN roles r ON r.id = u.role_id
    WHERE u.id = ? AND u.company_id = ? AND u.deleted_at IS NULL`, id, companyId);
}

/** May `user` approve something raised by `ownerId` (reporting tree, Admin/Director anyone)? */
export function canApproveFor(user, ownerId, module) {
  if (!(user.permissions?.[module] || []).includes('approve')) return false;
  if (['admin', 'director'].includes(user.base)) return true;
  if (Number(ownerId) === user.id) return false;
  const ids = scopeUserIds(user);
  return ids === null || ids.includes(Number(ownerId));
}

/** Approver display: reporting manager of a user. */
export function managerOf(userId) {
  return get(`SELECT m.id, m.name, r.name AS role FROM users u JOIN users m ON m.id = u.manager_id JOIN roles r ON r.id = m.role_id WHERE u.id = ?`, userId) || null;
}

export function activeEmployees(companyId) {
  return all(`SELECT u.id, u.name, u.manager_id, u.emp_code, u.photo, r.base, r.name AS role_name FROM users u JOIN roles r ON r.id = u.role_id
    WHERE u.company_id = ? AND u.deleted_at IS NULL AND u.status = 'Active' ORDER BY u.name`, companyId);
}
