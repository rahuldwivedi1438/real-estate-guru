// Super Admin (platform) portal API — PRD §5. Mounted at /api/sa behind requireAuth('platform').
import { Router } from 'express';
import crypto from 'node:crypto';
import { all, get, run, insert, update, json, getSetting, setSetting, tx } from '../db.js';
import {
  h, bad, notFound, forbidden, audit, notify, notifyPlatform, subscriptionState, planPricing,
  toCsv, sendCsv, paginate, addDays, addMonths, today, nowIso, normMobile, digits,
} from '../lib/common.js';
import { DEFAULT_PLATFORM_SETTINGS } from '../lib/defaults.js';

const r = Router();

// ---------------- permissions ----------------
const isSuper = (u) => u.role === 'Super Admin';
const allowed = (u, module, action = 'view') => isSuper(u) || (u.platformPerms?.[module] || []).includes(action);
const pp = (module, action = 'view') => (req, _res, next) => (allowed(req.user, module, action) ? next() : next(forbidden()));

const setting = (k) => getSetting(k, DEFAULT_PLATFORM_SETTINGS[k] ?? EXTRA_DEFAULTS[k]);
const DURATION_LABEL = (m) => (m === 12 ? '1 year' : m === 24 ? '2 years' : m === 1 ? '1 month' : `${m} months`);
const BASES = [['admin', 'Admin'], ['director', 'Director'], ['manager', 'Manager'], ['tl', 'Team Leader'], ['executive', 'Sales Executive'], ['hr', 'Reception / HR']];
const THEMES = ['indigo', 'ocean', 'emerald', 'sunset', 'maroon', 'graphite'];

/** Customer lifecycle bucket for list tabs. */
function bucket(c) {
  if (c.status !== 'Active') return 'deactivated';
  if (!c.plan_expiry) return 'active';
  const t = today(); const grace = Number(setting('grace_days'));
  if (c.plan_expiry < t) return c.plan_expiry >= addDays(t, -grace) ? 'grace' : 'expired';
  if (c.plan_expiry <= addDays(t, 7)) return 'expiring';
  return 'active';
}

function dateRange(q) {
  const t = today();
  switch (q.range) {
    case 'today': return [t, t];
    case 'week': return [addDays(t, -6), t];
    case 'year': return [`${t.slice(0, 4)}-01-01`, t];
    case 'lastmonth': { const s = addMonths(`${t.slice(0, 7)}-01`, -1); return [s, addDays(`${t.slice(0, 7)}-01`, -1)]; }
    case 'custom': return [q.from || addDays(t, -29), q.to || t];
    default: return [addDays(t, -29), t]; // month (last 30 days)
  }
}

// ======================= DASHBOARD =======================
r.get('/dashboard', pp('dashboard'), h((req, res) => {
  const t = today(); const [from, to] = dateRange(req.query);
  const planF = req.query.plan ? Number(req.query.plan) : null;
  const statusF = req.query.status || '';
  const companies = all('SELECT c.*, p.name AS plan_name FROM companies c LEFT JOIN plans p ON p.id = c.plan_id WHERE c.deleted_at IS NULL')
    .filter((c) => !planF || c.plan_id === planF).filter((c) => !statusF || c.status === statusF);
  const counts = { total: companies.length, active: 0, inactive: 0, suspended: 0 };
  for (const c of companies) counts[c.status.toLowerCase()] = (counts[c.status.toLowerCase()] || 0) + 1;
  const byPlan = {};
  for (const c of companies) byPlan[c.plan_name || 'None'] = (byPlan[c.plan_name || 'None'] || 0) + 1;
  const paidActive = companies.filter((c) => c.status === 'Active' && c.plan_name && c.plan_name !== 'Free' && c.plan_expiry >= t).length;
  const expiring7 = companies.filter((c) => c.status === 'Active' && c.plan_expiry && c.plan_expiry >= t && c.plan_expiry <= addDays(t, 7));
  const expiring1 = companies.filter((c) => c.status === 'Active' && c.plan_expiry === addDays(t, 1)).length;
  const expired = companies.filter((c) => c.plan_expiry && c.plan_expiry < t).length;
  const newThisMonth = companies.filter((c) => c.created_at.slice(0, 7) === t.slice(0, 7)).length;

  const pw = planF ? ' AND p.plan_id = ?' : ''; const pp_ = planF ? [planF] : [];
  const sumPay = (a, b) => get(`SELECT COUNT(*) n, COALESCE(SUM(amount),0) amt, COALESCE(SUM(amount - tax),0) net, COALESCE(SUM(discount),0) disc, COALESCE(SUM(tax),0) tax
    FROM payments p WHERE status = 'Success' AND date(created_at) BETWEEN ? AND ?${pw}`, a, b, ...pp_);
  const purchases = { today: sumPay(t, t), d7: sumPay(addDays(t, -6), t), d30: sumPay(addDays(t, -29), t) };
  const range = sumPay(from, to);
  const allTime = get(`SELECT COALESCE(SUM(amount),0) amt FROM payments p WHERE status='Success'${pw}`, ...pp_).amt;
  // MRR: net value of every successful payment whose coverage period includes today, spread per month
  const covering = all(`SELECT p.amount, p.tax, p.months, p.created_at FROM payments p WHERE status='Success' AND months > 0${pw}`, ...pp_)
    .filter((p) => addMonths(p.created_at.slice(0, 10), p.months) >= t);
  const mrr = Math.round(covering.reduce((a, p) => a + (p.amount - p.tax) / p.months, 0));
  const revenueByPlan = all(`SELECT pl.name, COALESCE(SUM(p.amount),0) amount, COUNT(*) n FROM payments p JOIN plans pl ON pl.id = p.plan_id
    WHERE p.status='Success' AND date(p.created_at) BETWEEN ? AND ?${pw} GROUP BY pl.name ORDER BY amount DESC`, from, to, ...pp_);
  const topDuration = get(`SELECT months, COUNT(*) n FROM payments p WHERE status='Success' AND date(created_at) BETWEEN ? AND ?${pw} GROUP BY months ORDER BY n DESC LIMIT 1`, from, to, ...pp_);

  // trend
  const gran = ['daily', 'monthly', 'yearly'].includes(req.query.trend) ? req.query.trend : 'monthly';
  let trend = [];
  if (gran === 'daily') {
    const rows = Object.fromEntries(all(`SELECT date(created_at) d, SUM(amount) v FROM payments p WHERE status='Success' AND date(created_at) >= ?${pw} GROUP BY d`, addDays(t, -29), ...pp_).map((x) => [x.d, x.v]));
    for (let i = 29; i >= 0; i--) { const d = addDays(t, -i); trend.push({ label: `${Number(d.slice(8))} ${MON[Number(d.slice(5, 7)) - 1]}`, value: rows[d] || 0 }); }
  } else if (gran === 'monthly') {
    const rows = Object.fromEntries(all(`SELECT substr(created_at,1,7) m, SUM(amount) v FROM payments p WHERE status='Success'${pw} GROUP BY m`, ...pp_).map((x) => [x.m, x.v]));
    for (let i = 11; i >= 0; i--) { const m = addMonths(`${t.slice(0, 7)}-01`, -i).slice(0, 7); trend.push({ label: `${MON[Number(m.slice(5)) - 1]} ${m.slice(2, 4)}`, value: rows[m] || 0 }); }
  } else {
    const rows = Object.fromEntries(all(`SELECT substr(created_at,1,4) y, SUM(amount) v FROM payments p WHERE status='Success'${pw} GROUP BY y`, ...pp_).map((x) => [x.y, x.v]));
    for (let i = 4; i >= 0; i--) { const y = String(Number(t.slice(0, 4)) - i); trend.push({ label: y, value: rows[y] || 0 }); }
  }

  const tickets = all("SELECT status, COUNT(*) n FROM tickets GROUP BY status");
  const sla = setting('ticket_sla_hours');
  const openTickets = all("SELECT priority, created_at FROM tickets WHERE status NOT IN ('Fixed','Closed')");
  const breached = openTickets.filter((x) => (Date.now() - new Date(x.created_at.replace(' ', 'T') + 'Z').getTime()) / 3600000 > (sla[x.priority] || 72)).length;
  const ages = { lt1d: 0, d1to3: 0, gt3d: 0 };
  for (const x of openTickets) { const hrs = (Date.now() - new Date(x.created_at.replace(' ', 'T') + 'Z').getTime()) / 3600000; if (hrs < 24) ages.lt1d++; else if (hrs < 72) ages.d1to3++; else ages.gt3d++; }

  const nearExpiry = expiring7.sort((a, b) => a.plan_expiry.localeCompare(b.plan_expiry)).slice(0, 6)
    .map((c) => ({ id: c.id, name: c.name, city: c.city, plan: c.plan_name, expiry: c.plan_expiry, autopay: !!c.autopay }));
  const recent = all(`SELECT p.id, p.amount, p.months, p.status, p.created_at, c.id AS company_id, c.name AS company, pl.name AS plan
    FROM payments p JOIN companies c ON c.id = p.company_id LEFT JOIN plans pl ON pl.id = p.plan_id ORDER BY p.created_at DESC LIMIT 6`);

  res.json({
    range: { from, to }, counts, byPlan, paidActive, newThisMonth, expiring7: expiring7.length, expiring1, expired,
    purchases, revenue: { range: range.amt, rangeNet: range.net, total: allTime, mrr, arr: mrr * 12, discount: range.disc, tax: range.tax, count: range.n },
    revenueByPlan, topPlan: revenueByPlan[0]?.name || null, topDuration: topDuration ? DURATION_LABEL(topDuration.months) : null,
    trend, tickets: Object.fromEntries(tickets.map((x) => [x.status, x.n])), ticketAges: ages, slaBreached: breached, nearExpiry, recent,
  });
}));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// ======================= CUSTOMERS =======================
function customerRows() {
  return all(`SELECT c.*, p.name AS plan_name, p.lead_limit, p.employee_limit,
      (SELECT COUNT(*) FROM leads l WHERE l.company_id = c.id AND l.deleted_at IS NULL) AS leads_used,
      (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id AND u.deleted_at IS NULL) AS employees_used
    FROM companies c LEFT JOIN plans p ON p.id = c.plan_id WHERE c.deleted_at IS NULL ORDER BY c.created_at DESC`)
    .map((c) => ({ ...c, settings: undefined, bucket: bucket(c) }));
}
function filterCustomers(req) {
  const { tab = 'all', q = '', plan = '', city = '' } = req.query;
  let rows = customerRows();
  const counts = { all: rows.length, active: 0, expiring: 0, grace: 0, expired: 0, deactivated: 0 };
  for (const c of rows) { counts[c.bucket]++; if (c.bucket === 'expiring') counts.active++; }
  if (tab === 'active') rows = rows.filter((c) => c.bucket === 'active' || c.bucket === 'expiring');
  else if (tab !== 'all') rows = rows.filter((c) => c.bucket === tab);
  if (plan) rows = rows.filter((c) => String(c.plan_id) === String(plan));
  if (city) rows = rows.filter((c) => (c.city || '').toLowerCase() === String(city).toLowerCase());
  if (q) {
    const s = String(q).toLowerCase(); const d = String(q).replace(/\D/g, '');
    rows = rows.filter((c) => [c.name, c.owner_name, c.email, c.city].some((v) => (v || '').toLowerCase().includes(s)) || (d.length >= 3 && digits(c.mobile).includes(d)));
  }
  return { rows, counts };
}

r.get('/customers', pp('customers'), h((req, res) => {
  const { rows, counts } = filterCustomers(req);
  const { limit, offset, page, pageSize } = paginate(req);
  const cities = [...new Set(all('SELECT city FROM companies WHERE deleted_at IS NULL AND city IS NOT NULL').map((x) => x.city))].sort();
  res.json({ items: rows.slice(offset, offset + limit), total: rows.length, page, pageSize, counts, cities });
}));

r.get('/customers/export', pp('customers', 'export'), h((req, res) => {
  const { rows } = filterCustomers(req);
  audit(req, 'export', 'customers', null, { records: rows.length });
  sendCsv(res, `customers-${today()}.csv`, toCsv(rows, [
    { label: 'Company', key: 'name' }, { label: 'Owner', key: 'owner_name' }, { label: 'Email', key: 'email' }, { label: 'Mobile', key: 'mobile' },
    { label: 'City', key: 'city' }, { label: 'Plan', key: 'plan_name' }, { label: 'Valid till', key: 'plan_expiry' }, { label: 'Leads used', key: 'leads_used' },
    { label: 'Employees', key: 'employees_used' }, { label: 'Status', key: 'status' }, { label: 'Created', get: (c) => c.created_at.slice(0, 10) },
  ]));
}));

function validateCustomer(b, { creating, id } = {}) {
  const errs = {};
  if (!String(b.name || '').trim()) errs.name = 'Enter the company name';
  if (!String(b.owner_name || '').trim()) errs.owner_name = 'Enter the owner / director name';
  if (!/^\S+@\S+\.\S+$/.test(String(b.email || '').trim())) errs.email = 'Enter a valid email';
  const m = normMobile(b.mobile);
  if (!m) errs.mobile = 'Enter a 10-digit mobile number';
  if (!String(b.address || '').trim()) errs.address = 'Enter the registered address';
  if (b.gstin && !/^[0-9A-Z]{15}$/i.test(String(b.gstin).trim())) errs.gstin = 'GSTIN must be 15 characters';
  if (b.pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/i.test(String(b.pan).trim())) errs.pan = 'PAN must look like ABCDE1234F';
  if (b.poc_email && !/^\S+@\S+\.\S+$/.test(String(b.poc_email).trim())) errs.poc_email = 'Enter a valid email';
  if (b.poc_mobile && !normMobile(b.poc_mobile)) errs.poc_mobile = 'Enter a 10-digit mobile number';
  if (creating && m) {
    const dup = get("SELECT u.id, c.name FROM users u JOIN companies c ON c.id = u.company_id WHERE replace(replace(u.mobile,' ',''),'+91','') = ? AND u.deleted_at IS NULL", digits(m));
    if (dup) errs.mobile = `This mobile already logs in to ${dup.name}`;
  }
  if (b.name && !errs.name) {
    const dup = get('SELECT id FROM companies WHERE lower(name) = lower(?) AND deleted_at IS NULL AND id != ?', String(b.name).trim(), id || 0);
    if (dup) errs.name = 'A customer with this name already exists';
  }
  if (Object.keys(errs).length) throw bad(Object.values(errs)[0], { fields: errs });
  return m;
}
const CUSTOMER_FIELDS = ['name', 'owner_name', 'email', 'website', 'logo', 'address', 'city', 'map_url', 'gstin', 'pan', 'id_proof', 'rera', 'poc_name', 'poc_mobile', 'poc_email'];
const clean = (b) => Object.fromEntries(CUSTOMER_FIELDS.filter((k) => b[k] !== undefined).map((k) => [k, typeof b[k] === 'string' ? (b[k].trim() || null) : b[k]]));

r.post('/customers', pp('customers', 'add'), h((req, res) => {
  const b = req.body || {};
  const mobile = validateCustomer(b, { creating: true });
  const free = get("SELECT * FROM plans WHERE is_default = 1 ORDER BY id LIMIT 1") || get("SELECT * FROM plans WHERE type = 'Free' ORDER BY id LIMIT 1");
  const out = tx(() => {
    const t = today();
    const cid = insert('companies', {
      ...clean(b), mobile, poc_mobile: b.poc_mobile ? normMobile(b.poc_mobile) : null, status: 'Active',
      theme: THEMES.includes(b.theme) ? b.theme : 'indigo', plan_id: free?.id || null, plan_months: 12, plan_start: t, plan_expiry: free ? addMonths(t, 12) : null,
    });
    const roleIds = {};
    for (const [base, name] of BASES) roleIds[base] = insert('roles', { company_id: cid, name, base, permissions: {}, is_default: 1 });
    const adminId = insert('users', { company_id: cid, emp_code: 'E-001', name: String(b.owner_name).trim(), mobile, whatsapp: mobile, email: String(b.email).trim(), role_id: roleIds.admin, joining_date: t });
    if (free) insert('plan_changes', { company_id: cid, from_plan_id: null, to_plan_id: free.id, new_expiry: addMonths(t, 12), reason: 'Default Free plan on sign-up', by_name: req.user.name });
    notify('company', adminId, { companyId: cid, type: 'plan_expiry', title: `Welcome to Real eState Guru, ${String(b.owner_name).split(' ')[0]}!`, body: 'You are on the Free plan. Log in with your mobile number and OTP.', link: '/subscription' });
    return { cid, adminId };
  });
  audit(req, 'create', 'company', out.cid, { name: b.name });
  notifyPlatform({ type: 'new_subscription', title: 'New customer added', body: `${b.name} · Free plan`, link: `/sa/customers/${out.cid}` });
  console.log(`[welcome] email + SMS to ${b.email} / ${mobile}: login at /login with mobile + OTP`);
  res.status(201).json({ id: out.cid, adminId: out.adminId, message: 'Customer created. Welcome email and SMS sent with login steps.' });
}));

function loadCompany(id) {
  const c = get('SELECT * FROM companies WHERE id = ? AND deleted_at IS NULL', id);
  if (!c) throw notFound('Customer not found');
  return c;
}

r.get('/customers/:id', pp('customers'), h((req, res) => {
  const c = loadCompany(req.params.id);
  const sub = subscriptionState(c.id);
  const plan = c.plan_id ? get('SELECT * FROM plans WHERE id = ?', c.plan_id) : null;
  const lastPay = get("SELECT * FROM payments WHERE company_id = ? AND status = 'Success' ORDER BY created_at DESC LIMIT 1", c.id);
  const payments = all('SELECT p.*, pl.name AS plan FROM payments p LEFT JOIN plans pl ON pl.id = p.plan_id WHERE p.company_id = ? ORDER BY p.created_at DESC', c.id);
  const tickets = all('SELECT * FROM tickets WHERE company_id = ? ORDER BY created_at DESC', c.id);
  const planChanges = all(`SELECT pc.*, f.name AS from_plan, t.name AS to_plan FROM plan_changes pc LEFT JOIN plans f ON f.id = pc.from_plan_id
    LEFT JOIN plans t ON t.id = pc.to_plan_id WHERE pc.company_id = ? ORDER BY pc.created_at DESC`, c.id);
  const activity = all('SELECT * FROM audit_logs WHERE company_id = ? OR (entity = \'company\' AND entity_id = ?) ORDER BY created_at DESC LIMIT 60', c.id, c.id);
  const admin = get(`SELECT u.id, u.name, u.mobile, u.email FROM users u JOIN roles r ON r.id = u.role_id WHERE u.company_id = ? AND r.base = 'admin' AND u.deleted_at IS NULL ORDER BY u.id LIMIT 1`, c.id);
  res.json({
    customer: { ...c, settings: undefined, bucket: bucket(c), code: `CUS-${String(c.id).padStart(5, '0')}` }, subscription: sub, plan, lastPayment: lastPay,
    payments, tickets, planChanges, activity, admin,
  });
}));

r.put('/customers/:id', pp('customers', 'edit'), h((req, res) => {
  const c = loadCompany(req.params.id);
  const b = { ...c, ...req.body };
  const mobile = validateCustomer(b, { id: c.id });
  update('companies', c.id, { ...clean(req.body), mobile, poc_mobile: b.poc_mobile ? normMobile(b.poc_mobile) : null });
  audit(req, 'update', 'company', c.id, { fields: Object.keys(clean(req.body)) });
  res.json({ ok: true });
}));

r.post('/customers/:id/status', pp('customers', 'edit'), h((req, res) => {
  const c = loadCompany(req.params.id);
  const status = req.body?.status;
  if (!['Active', 'Inactive', 'Suspended'].includes(status)) throw bad('Unknown status');
  if (status !== 'Active' && !String(req.body.reason || '').trim()) throw bad('Enter a reason');
  update('companies', c.id, { status });
  if (status !== 'Active') run("UPDATE sessions SET revoked = 1 WHERE company_id = ?", c.id);
  audit(req, status === 'Active' ? 'reactivate' : 'deactivate', 'company', c.id, { status, reason: req.body.reason || null });
  res.json({ ok: true });
}));

r.delete('/customers/:id', pp('customers', 'delete'), h((req, res) => {
  const c = loadCompany(req.params.id);
  if (!String(req.body?.reason || '').trim()) throw bad('Enter a reason');
  update('companies', c.id, { deleted_at: nowIso(), status: 'Inactive' });
  run('UPDATE sessions SET revoked = 1 WHERE company_id = ?', c.id);
  audit(req, 'delete', 'company', c.id, { reason: req.body.reason });
  res.json({ ok: true });
}));

/** Change plan / extend validity / custom plan — mandatory reason, logged. */
r.post('/customers/:id/plan', pp('customers', 'edit'), h((req, res) => {
  const c = loadCompany(req.params.id);
  const { mode = 'change', plan_id, months, expiry, extend_days, reason } = req.body || {};
  if (!String(reason || '').trim()) throw bad('A reason is required — it is saved in the customer log');
  let newPlan = c.plan_id; let newExpiry = c.plan_expiry; let newMonths = c.plan_months; let start = c.plan_start;
  if (mode === 'extend') {
    const n = Number(extend_days);
    if (expiry) newExpiry = expiry;
    else if (n > 0) newExpiry = addDays(c.plan_expiry && c.plan_expiry > today() ? c.plan_expiry : today(), n);
    else throw bad('Enter the number of days or a new expiry date');
    if (newExpiry <= today()) throw bad('New expiry must be in the future');
  } else {
    const p = get('SELECT * FROM plans WHERE id = ?', plan_id);
    if (!p) throw bad('Pick a plan');
    if (mode !== 'custom' && p.status === 'Stopped') throw bad('This plan is stopped');
    const m = Number(months) || 12;
    newPlan = p.id; newMonths = m; start = today();
    newExpiry = expiry || addMonths(today(), m);
  }
  tx(() => {
    update('companies', c.id, { plan_id: newPlan, plan_months: newMonths, plan_start: start, plan_expiry: newExpiry });
    insert('plan_changes', { company_id: c.id, from_plan_id: c.plan_id, to_plan_id: newPlan, old_expiry: c.plan_expiry, new_expiry: newExpiry, reason: String(reason).trim(), by_name: req.user.name });
  });
  audit(req, mode === 'extend' ? 'extend_validity' : 'change_plan', 'company', c.id, { from: c.plan_id, to: newPlan, expiry: newExpiry, reason });
  const p = get('SELECT name FROM plans WHERE id = ?', newPlan);
  const admins = all("SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE u.company_id = ? AND r.base IN ('admin','director') AND u.deleted_at IS NULL", c.id).map((x) => x.id);
  notify('company', admins, { companyId: c.id, type: 'plan_expiry', title: mode === 'extend' ? 'Your plan validity was extended' : `Your plan is now ${p?.name}`, body: `Valid till ${newExpiry}`, link: '/subscription' });
  res.json({ ok: true, expiry: newExpiry });
}));

r.post('/customers/:id/theme', pp('customers', 'edit'), h((req, res) => {
  const c = loadCompany(req.params.id);
  const theme = req.body?.theme || 'indigo';
  if (!THEMES.includes(theme)) throw bad('Unknown theme');
  update('companies', c.id, { theme });
  audit(req, 'change_theme', 'company', c.id, { theme });
  res.json({ ok: true });
}));

r.post('/customers/:id/remind', pp('customers', 'edit'), h((req, res) => {
  const c = loadCompany(req.params.id);
  const p = c.plan_id ? get('SELECT name FROM plans WHERE id = ?', c.plan_id) : null;
  const tpl = setting('expiry_reminders').template || 'Your plan expires on {date}.';
  const body = tpl.replace('{plan}', p?.name || '').replace('{date}', c.plan_expiry || '');
  const admins = all("SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE u.company_id = ? AND r.base IN ('admin','director') AND u.deleted_at IS NULL", c.id).map((x) => x.id);
  notify('company', admins, { companyId: c.id, type: 'plan_expiry', title: 'Plan renewal reminder', body, link: '/subscription' });
  audit(req, 'send_reminder', 'company', c.id, { channels: 'in-app, email' });
  res.json({ ok: true, sentTo: admins.length });
}));

// ======================= PLANS =======================
const DURATIONS = [1, 2, 3, 6, 12, 24];
function planOut(p) {
  const prices = json(p.prices, {});
  const pricing = Object.keys(prices).map(Number).sort((a, b) => a - b).map((m) => ({ months: m, label: DURATION_LABEL(m), ...planPricing(p, m) }));
  return { ...p, prices, features: json(p.features, {}), pricing, subscribers: get('SELECT COUNT(*) n FROM companies WHERE plan_id = ? AND deleted_at IS NULL', p.id).n };
}
r.get('/plans', pp('plans'), h((_req, res) => res.json(all('SELECT * FROM plans ORDER BY id').map(planOut))));

function validatePlan(b) {
  const errs = {};
  if (!String(b.name || '').trim()) errs.name = 'Enter a plan name';
  if (!['Free', 'Basic', 'Gold', 'Premium', 'Custom'].includes(b.type)) errs.type = 'Pick a plan type';
  for (const k of ['lead_limit', 'employee_limit', 'director_limit']) if (!(Number(b[k]) > 0)) errs[k] = 'Must be more than 0';
  const prices = {};
  for (const [m, v] of Object.entries(b.prices || {})) {
    if (!DURATIONS.includes(Number(m))) continue;
    if (v === '' || v === null || v === undefined) continue;
    if (!(Number(v) >= 0)) { errs.prices = 'Prices must be 0 or more'; continue; }
    prices[m] = Math.round(Number(v));
  }
  if (!Object.keys(prices).length) errs.prices = 'Add at least one duration with a price';
  const d = Number(b.discount_pct || 0);
  if (d < 0 || d > 100) errs.discount_pct = 'Discount must be 0 to 100';
  if (b.discount_from && b.discount_to && b.discount_from > b.discount_to) errs.discount_to = 'End date is before start date';
  if (!['Draft', 'Live', 'On hold', 'Stopped'].includes(b.status || 'Draft')) errs.status = 'Unknown status';
  if (Object.keys(errs).length) throw bad(Object.values(errs)[0], { fields: errs });
  return {
    name: String(b.name).trim(), type: b.type, lead_limit: Number(b.lead_limit), employee_limit: Number(b.employee_limit), director_limit: Number(b.director_limit),
    prices, discount_pct: Math.round(d), discount_from: b.discount_from || null, discount_to: b.discount_to || null,
    gst_applicable: b.gst_applicable === false ? 0 : 1, status: b.status || 'Draft', tagline: b.tagline || null, features: b.features || {},
  };
}
r.post('/plans', pp('plans', 'add'), h((req, res) => {
  const p = validatePlan(req.body || {});
  const id = insert('plans', p);
  audit(req, 'create', 'plan', id, { name: p.name });
  res.status(201).json(planOut(get('SELECT * FROM plans WHERE id = ?', id)));
}));
r.put('/plans/:id', pp('plans', 'edit'), h((req, res) => {
  const cur = get('SELECT * FROM plans WHERE id = ?', req.params.id);
  if (!cur) throw notFound('Plan not found');
  const p = validatePlan(req.body || {});
  if (cur.is_default && p.status !== 'Live') throw bad('The default sign-up plan must stay Live');
  update('plans', cur.id, p);
  audit(req, 'update', 'plan', cur.id, { name: p.name });
  res.json(planOut(get('SELECT * FROM plans WHERE id = ?', cur.id)));
}));
r.post('/plans/:id/clone', pp('plans', 'add'), h((req, res) => {
  const cur = get('SELECT * FROM plans WHERE id = ?', req.params.id);
  if (!cur) throw notFound('Plan not found');
  const { id: _i, created_at: _c, is_default: _d, ...rest } = cur;
  const id = insert('plans', { ...rest, name: `${cur.name} (copy)`, status: 'Draft', is_default: 0 });
  audit(req, 'clone', 'plan', id, { from: cur.id });
  res.status(201).json(planOut(get('SELECT * FROM plans WHERE id = ?', id)));
}));
r.post('/plans/:id/status', pp('plans', 'edit'), h((req, res) => {
  const cur = get('SELECT * FROM plans WHERE id = ?', req.params.id);
  if (!cur) throw notFound('Plan not found');
  const s = req.body?.status;
  if (!['Draft', 'Live', 'On hold', 'Stopped'].includes(s)) throw bad('Unknown status');
  if (cur.is_default && s !== 'Live') throw bad('The default sign-up plan must stay Live');
  update('plans', cur.id, { status: s });
  audit(req, 'status', 'plan', cur.id, { status: s });
  res.json({ ok: true });
}));

// ======================= PAYMENTS =======================
function paymentRows(req) {
  const { q = '', status = '', plan = '', method = '' } = req.query;
  const [from, to] = req.query.range === 'all' ? ['0000-01-01', '9999-12-31'] : dateRange(req.query);
  const where = ['date(p.created_at) BETWEEN ? AND ?']; const params = [from, to];
  if (status) { where.push('p.status = ?'); params.push(status); }
  if (plan) { where.push('p.plan_id = ?'); params.push(plan); }
  if (method) { where.push('p.method = ?'); params.push(method); }
  if (req.query.company) { where.push('p.company_id = ?'); params.push(req.query.company); }
  if (q) { where.push('(c.name LIKE ? OR p.invoice_no LIKE ? OR p.txn_id LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  return all(`SELECT p.*, c.name AS company, pl.name AS plan FROM payments p JOIN companies c ON c.id = p.company_id LEFT JOIN plans pl ON pl.id = p.plan_id
    WHERE ${where.join(' AND ')} ORDER BY p.created_at DESC`, ...params);
}
r.get('/payments', pp('payments'), h((req, res) => {
  const rows = paymentRows(req);
  const { limit, offset, page, pageSize } = paginate(req);
  const t = today(); const m0 = `${t.slice(0, 7)}-01`;
  const month = get("SELECT COUNT(*) n, COALESCE(SUM(amount),0) amt, COALESCE(SUM(tax),0) tax FROM payments WHERE status='Success' AND date(created_at) >= ?", m0);
  const failed = get("SELECT COUNT(*) n FROM payments WHERE status='Failed' AND date(created_at) >= ?", m0).n;
  const paid = get("SELECT COUNT(*) n, SUM(autopay) a FROM companies c JOIN plans p ON p.id = c.plan_id WHERE c.deleted_at IS NULL AND p.type != 'Free'");
  const totals = rows.reduce((a, p) => (p.status === 'Success' ? { amount: a.amount + p.amount, tax: a.tax + p.tax, discount: a.discount + p.discount } : a), { amount: 0, tax: 0, discount: 0 });
  res.json({
    items: rows.slice(offset, offset + limit), total: rows.length, page, pageSize, totals,
    summary: { monthAmount: month.amt, monthCount: month.n, monthTax: month.tax, failed, autopay: paid.a || 0, paidCustomers: paid.n, gstPct: setting('gst_pct') },
    methods: all('SELECT DISTINCT method FROM payments WHERE method IS NOT NULL ORDER BY method').map((x) => x.method),
  });
}));
r.get('/payments/export', pp('payments', 'export'), h((req, res) => {
  const rows = paymentRows(req);
  audit(req, 'export', 'payments', null, { records: rows.length });
  sendCsv(res, `payments-${today()}.csv`, toCsv(rows, [
    { label: 'Date', get: (p) => p.created_at.slice(0, 10) }, { label: 'Customer', key: 'company' }, { label: 'Plan', key: 'plan' },
    { label: 'Duration', get: (p) => DURATION_LABEL(p.months) }, { label: 'List price', key: 'list_price' }, { label: 'Discount', key: 'discount' },
    { label: 'GST', key: 'tax' }, { label: 'Paid', key: 'amount' }, { label: 'Method', key: 'method' }, { label: 'Transaction ID', key: 'txn_id' },
    { label: 'Status', key: 'status' }, { label: 'Invoice', key: 'invoice_no' },
  ]));
}));
r.get('/payments/:id/invoice', pp('payments'), h((req, res) => {
  const p = get('SELECT p.*, pl.name AS plan FROM payments p LEFT JOIN plans pl ON pl.id = p.plan_id WHERE p.id = ?', req.params.id);
  if (!p) throw notFound('Payment not found');
  if (p.status !== 'Success' && p.status !== 'Refunded') throw bad('Invoices are issued only for successful payments');
  const c = get('SELECT name, owner_name, email, mobile, address, city, gstin, pan FROM companies WHERE id = ?', p.company_id);
  const gstPct = setting('gst_pct'); const intra = (c.gstin || '').startsWith('29'); // seller registered in Karnataka (29)
  res.json({
    payment: { ...p, duration: DURATION_LABEL(p.months) }, customer: c, gstPct,
    taxSplit: intra ? { cgst: Math.round(p.tax / 2), sgst: p.tax - Math.round(p.tax / 2) } : { igst: p.tax },
    seller: { name: 'Real eState Guru Technologies Pvt. Ltd.', address: '3rd Floor, Koramangala 5th Block, Bengaluru 560095', gstin: '29AAKCR4521M1Z3', pan: 'AAKCR4521M', sac: '998314' },
  });
}));
r.post('/payments/:id/refund', pp('payments', 'edit'), h((req, res) => {
  const p = get('SELECT * FROM payments WHERE id = ?', req.params.id);
  if (!p) throw notFound('Payment not found');
  if (p.status !== 'Success') throw bad('Only successful payments can be refunded');
  if (!String(req.body?.reason || '').trim()) throw bad('Enter a reason');
  update('payments', p.id, { status: 'Refunded' });
  audit(req, 'refund', 'payment', p.id, { reason: req.body.reason, company_id: p.company_id });
  res.json({ ok: true });
}));

// ======================= TICKETS =======================
function ticketSla(t) {
  const hours = setting('ticket_sla_hours')[t.priority] || 72;
  const due = new Date(new Date(t.created_at.replace(' ', 'T') + 'Z').getTime() + hours * 3600000);
  const done = ['Fixed', 'Closed'].includes(t.status);
  return { slaHours: hours, slaDue: due.toISOString(), slaBreached: !done && due.getTime() < Date.now() };
}
r.get('/tickets', pp('tickets'), h((req, res) => {
  const { status = '', q = '', category = '', priority = '', company = '' } = req.query;
  const where = ['1=1']; const p = [];
  if (category) { where.push('t.category = ?'); p.push(category); }
  if (priority) { where.push('t.priority = ?'); p.push(priority); }
  if (company) { where.push('t.company_id = ?'); p.push(company); }
  if (q) { where.push('(t.code LIKE ? OR t.subject LIKE ? OR c.name LIKE ?)'); p.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  const rows = all(`SELECT t.*, c.name AS company, pu.name AS assignee, (SELECT r.name FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = t.raised_by) AS raised_role
    FROM tickets t LEFT JOIN companies c ON c.id = t.company_id LEFT JOIN platform_users pu ON pu.id = t.assignee_id
    WHERE ${where.join(' AND ')} ORDER BY t.created_at DESC`, ...p).map((t) => ({ ...t, ...ticketSla(t) }));
  const counts = { All: rows.length };
  for (const t of rows) counts[t.status] = (counts[t.status] || 0) + 1;
  const items = status ? rows.filter((t) => t.status === status) : rows;
  const { limit, offset, page, pageSize } = paginate(req);
  res.json({ items: items.slice(offset, offset + limit), total: items.length, page, pageSize, counts, statuses: setting('ticket_statuses') });
}));
r.get('/tickets/:id', pp('tickets'), h((req, res) => {
  const t = get(`SELECT t.*, c.name AS company, pu.name AS assignee FROM tickets t LEFT JOIN companies c ON c.id = t.company_id
    LEFT JOIN platform_users pu ON pu.id = t.assignee_id WHERE t.id = ?`, req.params.id);
  if (!t) throw notFound('Ticket not found');
  res.json({ ...t, ...ticketSla(t), events: all('SELECT * FROM ticket_events WHERE ticket_id = ? ORDER BY created_at', t.id) });
}));
r.post('/tickets/:id/status', pp('tickets', 'edit'), h((req, res) => {
  const t = get('SELECT * FROM tickets WHERE id = ?', req.params.id);
  if (!t) throw notFound('Ticket not found');
  const { status, remark, assignee_id, notifyRaiser = true } = req.body || {};
  const valid = setting('ticket_statuses').filter((s) => s.active).map((s) => s.name);
  if (!valid.includes(status)) throw bad('Pick a valid status');
  if (!String(remark || '').trim()) throw bad('A remark to the customer is required');
  if (assignee_id && !get("SELECT id FROM platform_users WHERE id = ? AND deleted_at IS NULL AND status = 'Active'", assignee_id)) throw bad('Assignee not found');
  update('tickets', t.id, { status, assignee_id: assignee_id ? Number(assignee_id) : t.assignee_id, updated_at: nowIso() });
  insert('ticket_events', { ticket_id: t.id, kind: 'status', status, remark: String(remark).trim(), by_name: req.user.name, by_side: 'platform' });
  if (notifyRaiser && t.raised_by && t.company_id) {
    notify('company', t.raised_by, { companyId: t.company_id, type: 'ticket_update', title: `Ticket ${t.code} is ${status}`, body: String(remark).trim().slice(0, 140), link: '/support' });
    console.log(`[email] ticket ${t.code} update to raiser #${t.raised_by}`);
  }
  audit(req, 'ticket_status', 'ticket', t.id, { from: t.status, to: status, company_id: t.company_id });
  res.json({ ok: true });
}));
r.post('/tickets/:id/reply', pp('tickets', 'edit'), h((req, res) => {
  const t = get('SELECT * FROM tickets WHERE id = ?', req.params.id);
  if (!t) throw notFound('Ticket not found');
  const msg = String(req.body?.message || '').trim();
  if (!msg) throw bad('Write a reply');
  insert('ticket_events', { ticket_id: t.id, kind: 'reply', remark: msg, by_name: req.user.name, by_side: 'platform' });
  update('tickets', t.id, { updated_at: nowIso() });
  if (t.raised_by) notify('company', t.raised_by, { companyId: t.company_id, type: 'ticket_update', title: `Reply on ${t.code}`, body: msg.slice(0, 140), link: '/support' });
  res.json({ ok: true });
}));

// ======================= PLATFORM USERS & ROLES =======================
r.get('/users', pp('users'), h((_req, res) => {
  const rows = all(`SELECT pu.*, pr.name AS role, (SELECT MAX(last_seen) FROM sessions s WHERE s.user_type = 'platform' AND s.user_id = pu.id) AS last_seen
    FROM platform_users pu LEFT JOIN platform_roles pr ON pr.id = pu.role_id WHERE pu.deleted_at IS NULL ORDER BY pu.id`);
  res.json(rows);
}));
function validateUser(b, id) {
  const errs = {};
  if (!String(b.name || '').trim()) errs.name = 'Enter a name';
  if (!/^\S+@\S+\.\S+$/.test(String(b.email || ''))) errs.email = 'Enter a valid email';
  const m = normMobile(b.mobile); if (!m) errs.mobile = 'Enter a 10-digit mobile number';
  if (!get('SELECT id FROM platform_roles WHERE id = ?', b.role_id)) errs.role_id = 'Pick a role';
  if (m && get("SELECT id FROM platform_users WHERE replace(replace(mobile,' ',''),'+91','') = ? AND deleted_at IS NULL AND id != ?", digits(m), id || 0)) errs.mobile = 'Another platform user has this mobile';
  if (b.email && get('SELECT id FROM platform_users WHERE lower(email) = lower(?) AND deleted_at IS NULL AND id != ?', String(b.email).trim(), id || 0)) errs.email = 'Another platform user has this email';
  if (b.emp_code && get('SELECT id FROM platform_users WHERE emp_code = ? AND deleted_at IS NULL AND id != ?', b.emp_code, id || 0)) errs.emp_code = 'Employee ID already used';
  if (Object.keys(errs).length) throw bad(Object.values(errs)[0], { fields: errs });
  return { name: String(b.name).trim(), email: String(b.email).trim(), mobile: m, designation: b.designation || null, role_id: Number(b.role_id), emp_code: b.emp_code || null, photo: b.photo || null };
}
r.post('/users', pp('users', 'add'), h((req, res) => {
  const u = validateUser(req.body || {});
  if (!u.emp_code) { const n = get('SELECT COUNT(*) n FROM platform_users').n + 1; u.emp_code = `EMP-${String(n).padStart(3, '0')}`; }
  const id = insert('platform_users', u);
  audit(req, 'create', 'platform_user', id, { name: u.name });
  res.status(201).json({ id });
}));
r.put('/users/:id', pp('users', 'edit'), h((req, res) => {
  const cur = get('SELECT * FROM platform_users WHERE id = ? AND deleted_at IS NULL', req.params.id);
  if (!cur) throw notFound('User not found');
  const u = validateUser({ ...cur, ...req.body }, cur.id);
  const superRole = get("SELECT id FROM platform_roles WHERE name = 'Super Admin'")?.id;
  if (cur.role_id === superRole && u.role_id !== superRole && get('SELECT COUNT(*) n FROM platform_users WHERE role_id = ? AND deleted_at IS NULL AND status = \'Active\'', superRole).n <= 1) throw bad('There must be at least one active Super Admin');
  update('platform_users', cur.id, u);
  audit(req, 'update', 'platform_user', cur.id);
  res.json({ ok: true });
}));
r.post('/users/:id/status', pp('users', 'edit'), h((req, res) => {
  const cur = get('SELECT * FROM platform_users WHERE id = ? AND deleted_at IS NULL', req.params.id);
  if (!cur) throw notFound('User not found');
  if (cur.id === req.user.id) throw bad('You cannot deactivate yourself');
  const status = req.body?.status === 'Active' ? 'Active' : 'Inactive';
  update('platform_users', cur.id, { status });
  if (status !== 'Active') run("UPDATE sessions SET revoked = 1 WHERE user_type = 'platform' AND user_id = ?", cur.id);
  audit(req, status === 'Active' ? 'reactivate' : 'deactivate', 'platform_user', cur.id);
  res.json({ ok: true });
}));
r.delete('/users/:id', pp('users', 'delete'), h((req, res) => {
  const cur = get('SELECT * FROM platform_users WHERE id = ? AND deleted_at IS NULL', req.params.id);
  if (!cur) throw notFound('User not found');
  if (cur.id === req.user.id) throw bad('You cannot delete yourself');
  update('platform_users', cur.id, { deleted_at: nowIso(), status: 'Inactive' });
  run("UPDATE sessions SET revoked = 1 WHERE user_type = 'platform' AND user_id = ?", cur.id);
  run("UPDATE tickets SET assignee_id = NULL WHERE assignee_id = ? AND status NOT IN ('Fixed','Closed')", cur.id);
  audit(req, 'delete', 'platform_user', cur.id);
  res.json({ ok: true });
}));

export const PLATFORM_MODULES = ['dashboard', 'customers', 'plans', 'payments', 'tickets', 'users', 'settings'];
r.get('/roles', pp('users'), h((_req, res) => {
  res.json({ modules: PLATFORM_MODULES, roles: all('SELECT pr.*, (SELECT COUNT(*) FROM platform_users pu WHERE pu.role_id = pr.id AND pu.deleted_at IS NULL) AS users FROM platform_roles pr ORDER BY id').map((x) => ({ ...x, permissions: json(x.permissions, {}) })) });
}));
function cleanPerms(p = {}) {
  const out = {};
  for (const m of PLATFORM_MODULES) out[m] = (Array.isArray(p[m]) ? p[m] : []).filter((a) => ['view', 'add', 'edit', 'delete', 'export'].includes(a));
  return out;
}
r.post('/roles', pp('settings', 'edit'), h((req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) throw bad('Enter a role name');
  if (get('SELECT id FROM platform_roles WHERE lower(name) = lower(?)', name)) throw bad('A role with this name exists');
  const id = insert('platform_roles', { name, permissions: cleanPerms(req.body.permissions) });
  audit(req, 'create', 'platform_role', id, { name });
  res.status(201).json({ id });
}));
r.put('/roles/:id', pp('settings', 'edit'), h((req, res) => {
  const cur = get('SELECT * FROM platform_roles WHERE id = ?', req.params.id);
  if (!cur) throw notFound('Role not found');
  if (cur.is_system) throw bad('The Super Admin role always has full access');
  const name = String(req.body?.name || cur.name).trim();
  update('platform_roles', cur.id, { name, permissions: cleanPerms(req.body.permissions) });
  audit(req, 'permission_change', 'platform_role', cur.id, { before: json(cur.permissions, {}), after: cleanPerms(req.body.permissions) });
  res.json({ ok: true });
}));
r.delete('/roles/:id', pp('settings', 'edit'), h((req, res) => {
  const cur = get('SELECT * FROM platform_roles WHERE id = ?', req.params.id);
  if (!cur) throw notFound('Role not found');
  if (cur.is_system) throw bad('System roles cannot be deleted');
  if (get('SELECT COUNT(*) n FROM platform_users WHERE role_id = ? AND deleted_at IS NULL', cur.id).n) throw bad('Move users off this role first');
  run('DELETE FROM platform_roles WHERE id = ?', cur.id);
  audit(req, 'delete', 'platform_role', cur.id);
  res.json({ ok: true });
}));

// ======================= SETTINGS =======================
const EXTRA_DEFAULTS = {
  default_theme: 'indigo',
  theme_options: { perCustomer: true, adminsCanChange: false, mode: 'light' },
  providers: { smsProvider: 'Airtel IQ (DLT)', smsSender: 'REGURU', dltEntityId: '', emailFrom: 'no-reply@realestateguru.in', whatsappEnabled: false },
  legal: { tosVersion: '1.0', privacyVersion: '1.0', dpaVersion: '1.0', aupVersion: '1.0', updatedAt: null },
};
const SETTING_KEYS = [...Object.keys(DEFAULT_PLATFORM_SETTINGS), ...Object.keys(EXTRA_DEFAULTS)];
r.get('/settings', pp('settings'), h((_req, res) => {
  const out = {}; for (const k of SETTING_KEYS) out[k] = setting(k);
  out.customThemeCount = get("SELECT COUNT(*) n FROM companies WHERE deleted_at IS NULL AND theme != 'indigo'").n;
  res.json(out);
}));
r.put('/settings', pp('settings', 'edit'), h((req, res) => {
  const b = req.body || {};
  const SA_ONLY = ['grace_days', 'expiry_reminders', 'themes', 'default_theme', 'theme_options'];
  if (!isSuper(req.user) && Object.keys(b).some((k) => SA_ONLY.includes(k))) throw forbidden('Only Super Admin can change themes, reminders and the grace period');
  if (b.grace_days !== undefined && !(Number(b.grace_days) >= 0 && Number(b.grace_days) <= 90)) throw bad('Grace period must be 0–90 days');
  if (b.gst_pct !== undefined && !(Number(b.gst_pct) >= 0 && Number(b.gst_pct) <= 28)) throw bad('GST must be 0–28%');
  if (b.ticket_statuses) {
    const names = b.ticket_statuses.map((s) => String(s.name || '').trim());
    if (names.some((n) => !n)) throw bad('Status names cannot be empty');
    if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) throw bad('Status names must be unique');
    if (!b.ticket_statuses.some((s) => s.active)) throw bad('Keep at least one active status');
  }
  if (b.expiry_reminders?.days && b.expiry_reminders.days.some((d) => !(Number(d) >= 0 && Number(d) <= 90))) throw bad('Reminder days must be 0–90');
  if (b.coupons && b.coupons.some((c) => !String(c.code || '').trim() || !(Number(c.pct) > 0 && Number(c.pct) <= 100))) throw bad('Each coupon needs a code and a 1–100% discount');
  const changed = [];
  for (const k of SETTING_KEYS) if (b[k] !== undefined) {
    setSetting(k, k === 'grace_days' || k === 'gst_pct' || k === 'data_retention_days' ? Number(b[k]) : b[k]); changed.push(k);
  }
  audit(req, 'update_settings', 'platform_settings', null, { keys: changed });
  res.json({ ok: true, changed });
}));

// ======================= PROFILE =======================
const pendingContact = new Map(); // userId → { field, value, code, exp }
r.get('/profile', h((req, res) => {
  const u = get('SELECT pu.*, pr.name AS role FROM platform_users pu LEFT JOIN platform_roles pr ON pr.id = pu.role_id WHERE pu.id = ?', req.user.id);
  res.json(u);
}));
r.put('/profile', h((req, res) => {
  const b = req.body || {};
  if (b.name !== undefined && !String(b.name).trim()) throw bad('Enter your name');
  update('platform_users', req.user.id, {
    name: b.name !== undefined ? String(b.name).trim() : undefined, designation: b.designation, address: b.address, photo: b.photo,
  });
  audit(req, 'update_profile', 'platform_user', req.user.id);
  res.json({ ok: true });
}));
r.post('/profile/contact/otp', h((req, res) => {
  const { field, value } = req.body || {};
  if (!['email', 'mobile'].includes(field)) throw bad('Unknown field');
  let v = String(value || '').trim();
  if (field === 'mobile') { v = normMobile(v); if (!v) throw bad('Enter a 10-digit mobile number'); if (get("SELECT id FROM platform_users WHERE replace(replace(mobile,' ',''),'+91','') = ? AND id != ? AND deleted_at IS NULL", digits(v), req.user.id)) throw bad('Another user has this mobile'); }
  else { if (!/^\S+@\S+\.\S+$/.test(v)) throw bad('Enter a valid email'); if (get('SELECT id FROM platform_users WHERE lower(email) = lower(?) AND id != ? AND deleted_at IS NULL', v, req.user.id)) throw bad('Another user has this email'); }
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  pendingContact.set(req.user.id, { field, value: v, code, exp: Date.now() + 5 * 60000, tries: 0 });
  console.log(`[OTP] profile ${field} change for platform user ${req.user.id} → ${code}`);
  res.json({ ok: true, sentTo: v, ...(process.env.NODE_ENV !== 'production' ? { devOtp: code } : {}) });
}));
r.post('/profile/contact/verify', h((req, res) => {
  const p = pendingContact.get(req.user.id);
  if (!p || p.exp < Date.now()) throw bad('OTP expired. Request a new one.');
  if (String(req.body?.code || '').trim() !== p.code) {
    p.tries++; if (p.tries >= 5) pendingContact.delete(req.user.id);
    throw bad('Wrong OTP');
  }
  pendingContact.delete(req.user.id);
  update('platform_users', req.user.id, { [p.field]: p.value });
  audit(req, `change_${p.field}`, 'platform_user', req.user.id);
  res.json({ ok: true, [p.field]: p.value });
}));

export default r;
