// Shared helpers: errors, audit, notifications, company settings, subscription state, formatting.
import { all, get, run, insert, json, getSetting, update } from '../db.js';
import { DEFAULT_COMPANY_SETTINGS } from './defaults.js';
import { can } from './rbac.js';

export class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
export const bad = (msg, extra) => new HttpError(400, msg, extra);
export const forbidden = (msg = 'You do not have permission to do this') => new HttpError(403, msg);
export const notFound = (msg = 'Not found') => new HttpError(404, msg);

/** Wrap async/sync route handlers so thrown errors reach the error middleware. */
export const h = (fn) => (req, res, next) => {
  try { const r = fn(req, res, next); if (r && typeof r.catch === 'function') r.catch(next); } catch (e) { next(e); }
};

/** Route guard: require a permission (company users). Platform users pass. */
export const requirePerm = (module, action = 'view') => (req, _res, next) => {
  if (!can(req.user, module, action)) return next(forbidden());
  next();
};

/** Block writes while a tenant is in its read-only grace period. */
export const writable = (req, _res, next) => {
  if (req.user?.readOnly && req.method !== 'GET') {
    return next(new HttpError(402, 'Your plan has expired. The account is read-only until you renew.'));
  }
  next();
};

export function audit(req, action, entity, entityId, details) {
  const u = req.user || {};
  insert('audit_logs', {
    company_id: u.company_id ?? null, actor_type: u.type || 'system', actor_id: u.id ?? null, actor_name: u.name || 'System',
    impersonator_id: u.impersonator?.id ?? null, impersonator_name: u.impersonator?.name ?? null,
    action, entity, entity_id: entityId ?? null, details: details ? JSON.stringify(details) : null,
    ip: req.ip || null,
  });
}

/** Create in-app notifications. userType: 'company' | 'platform'. */
export function notify(userType, userIds, { companyId = null, type, title, body = '', link = '' }) {
  const ids = [...new Set((Array.isArray(userIds) ? userIds : [userIds]).filter(Boolean))];
  for (const id of ids) insert('notifications', { user_type: userType, user_id: id, company_id: companyId, type, title, body, link });
}
/** Notify every active platform user (Super Admin team). */
export function notifyPlatform(n) {
  const ids = all("SELECT id FROM platform_users WHERE status = 'Active' AND deleted_at IS NULL").map((r) => r.id);
  notify('platform', ids, n);
}

export function companySettings(companyId) {
  const c = get('SELECT settings FROM companies WHERE id = ?', companyId);
  return { ...DEFAULT_COMPANY_SETTINGS, ...json(c?.settings, {}) };
}
export function saveCompanySettings(companyId, patch) {
  const cur = json(get('SELECT settings FROM companies WHERE id = ?', companyId)?.settings, {});
  update('companies', companyId, { settings: { ...cur, ...patch } });
  return companySettings(companyId);
}

// Business dates are in IST (PRD §7.4).
export const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
export const nowIso = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
export function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
}
export function addMonths(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10);
}
export function daysBetween(a, b) {
  return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
}

/**
 * Subscription state for a company: active | grace | expired, with days left and usage vs limits.
 */
export function subscriptionState(companyId) {
  const c = get('SELECT * FROM companies WHERE id = ?', companyId);
  if (!c) return null;
  const plan = c.plan_id ? get('SELECT * FROM plans WHERE id = ?', c.plan_id) : null;
  const grace = Number(getSetting('grace_days', 7));
  const t = today();
  let state = 'active';
  let daysLeft = c.plan_expiry ? daysBetween(t, c.plan_expiry) : 9999;
  if (c.plan_expiry && daysLeft < 0) state = daysLeft >= -grace ? 'grace' : 'expired';
  const usage = {
    leads: get('SELECT COUNT(*) n FROM leads WHERE company_id = ? AND deleted_at IS NULL', companyId).n,
    employees: get('SELECT COUNT(*) n FROM users WHERE company_id = ? AND deleted_at IS NULL', companyId).n,
    directors: get(`SELECT COUNT(*) n FROM users u JOIN roles r ON r.id=u.role_id WHERE u.company_id = ? AND r.base='director' AND u.deleted_at IS NULL`, companyId).n,
  };
  const limits = plan ? { leads: plan.lead_limit, employees: plan.employee_limit, directors: plan.director_limit } : { leads: 0, employees: 0, directors: 0 };
  return {
    state, daysLeft, graceDays: grace, graceEnds: c.plan_expiry ? addDays(c.plan_expiry, grace) : null,
    plan: plan ? { id: plan.id, name: plan.name, type: plan.type, features: json(plan.features, {}) } : null,
    months: c.plan_months, start: c.plan_start, expiry: c.plan_expiry, autopay: !!c.autopay, usage, limits,
  };
}

/** Enforce plan limits (PRD §5.4: warn at 90%, block at 100%). kind: leads | employees | directors */
export function assertWithinLimit(companyId, kind, adding = 1) {
  const s = subscriptionState(companyId);
  if (!s?.plan) return;
  const used = s.usage[kind]; const limit = s.limits[kind];
  if (used + adding > limit) {
    throw new HttpError(402, `Your ${s.plan.name} plan allows ${limit.toLocaleString('en-IN')} ${kind}. Upgrade your plan to add more.`, { limitReached: kind });
  }
}

/** Discounted price = price × (1 − discount %), rounded to nearest rupee (PRD §5.4). */
export function planPricing(plan, months) {
  const prices = typeof plan.prices === 'string' ? json(plan.prices, {}) : plan.prices || {};
  const list = Number(prices[String(months)] || 0);
  const t = today();
  const discountActive = plan.discount_pct > 0 && (!plan.discount_from || plan.discount_from <= t) && (!plan.discount_to || plan.discount_to >= t);
  const pct = discountActive ? plan.discount_pct : 0;
  const price = Math.round(list * (1 - pct / 100));
  return { list, pct, price, discount: list - price };
}

export function pick(obj, keys) {
  const o = {}; for (const k of keys) if (obj[k] !== undefined) o[k] = obj[k]; return o;
}

/** Normalise an Indian mobile to "+91 XXXXX XXXXX" display form; identity compares digits only. */
export function normMobile(m) {
  const d = String(m || '').replace(/\D/g, '');
  const ten = d.length > 10 ? d.slice(-10) : d;
  if (ten.length !== 10) return null;
  return `+91 ${ten.slice(0, 5)} ${ten.slice(5)}`;
}
export const digits = (m) => String(m || '').replace(/\D/g, '').slice(-10);

export function paginate(req) {
  const size = [25, 50, 100].includes(Number(req.query.pageSize)) ? Number(req.query.pageSize) : 25;
  const page = Math.max(1, Number(req.query.page) || 1);
  return { limit: size, offset: (page - 1) * size, page, pageSize: size };
}

export function toCsv(rows, columns) {
  const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [columns.map((c) => esc(c.label)).join(','), ...rows.map((r) => columns.map((c) => esc(typeof c.get === 'function' ? c.get(r) : r[c.key])).join(','))].join('\n');
}
export function sendCsv(res, filename, csv) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send('﻿' + csv);
}

export { run, get, all, insert, update, json };

/** Field masking (Settings → Roles → "mask mobile numbers"): true when the user's role hides buyer phone numbers. */
export function masksMobile(user) {
  if (!user || user.type !== 'company' || ['admin', 'director'].includes(user.base)) return false;
  return !!companySettings(user.company_id).fieldMasking?.[user.roleId]?.mobile;
}
const PHONE_KEYS = new Set(['mobile', 'whatsapp', 'alt_mobile']);
const maskPhone = (v) => { const d = String(v || '').replace(/\D/g, '').slice(-10); return d.length === 10 ? `+91 ${d.slice(0, 2)}XXX XXX${d.slice(8)}` : v; };
function deepMask(x) {
  if (Array.isArray(x)) return x.map(deepMask);
  if (x && typeof x === 'object') { const o = {}; for (const [k, v] of Object.entries(x)) o[k] = PHONE_KEYS.has(k) && typeof v === 'string' ? maskPhone(v) : deepMask(v); return o; }
  return x;
}
/** Middleware: masks buyer phone numbers in JSON responses for masked roles; blocks exports of raw numbers. */
export function maskBuyerPhones(req, res, next) {
  if (!masksMobile(req.user)) return next();
  const orig = res.json.bind(res);
  res.json = (body) => orig(deepMask(body));
  // never let a masked value overwrite the real number on edits
  if (req.method !== 'GET' && req.body && typeof req.body === 'object') {
    for (const k of PHONE_KEYS) if (typeof req.body[k] === 'string' && /X{3}/.test(req.body[k])) delete req.body[k];
  }
  res.setHeader('X-Masked', 'mobile');
  if (/\/export/.test(req.path)) return next(new HttpError(403, 'Your role cannot export buyer phone numbers'));
  next();
}
