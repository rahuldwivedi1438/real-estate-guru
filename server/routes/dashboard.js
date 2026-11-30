// Company dashboards (PRD §6.1): Business / Finance / Employee tabs for Admin & Director, team view for
// Manager & TL, personal view for Executives and a front-desk view for Reception / HR. All data is scope-filtered.
import { Router } from 'express';
import { h, bad, forbidden, audit, companySettings, toCsv, sendCsv, today, addDays, all, get, insert, update, json } from '../lib/common.js';
import { can, scopeUserIds, inScope, BASE_ROLES } from '../lib/rbac.js';
import { clientScopeSql, financeAccess, financeSummaries, instalmentStatus } from '../lib/clients-finance.js';

const r = Router();

// ---------- helpers ----------
const pad = (n) => String(n).padStart(2, '0');
const isoD = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function rangeOf(q) {
  const t = today(); const d = new Date(`${t}T00:00:00`);
  switch (q.range) {
    case 'today': return { from: t, to: t, label: 'Today' };
    case 'lastmonth': { const a = new Date(d.getFullYear(), d.getMonth() - 1, 1); const b = new Date(d.getFullYear(), d.getMonth(), 0); return { from: isoD(a), to: isoD(b), label: 'Last month' }; }
    case 'month': return { from: `${t.slice(0, 8)}01`, to: t, label: 'This month' };
    case 'year': return { from: `${t.slice(0, 4)}-01-01`, to: t, label: 'This year' };
    case 'custom': {
      const from = /^\d{4}-\d{2}-\d{2}$/.test(q.from || '') ? q.from : t; const to = /^\d{4}-\d{2}-\d{2}$/.test(q.to || '') ? q.to : t;
      if (from > to) throw bad('Start date must be before end date');
      return { from, to, label: `${from} – ${to}` };
    }
    default: { const dow = (d.getDay() + 6) % 7; const m = new Date(d); m.setDate(d.getDate() - dow); return { from: isoD(m), to: t, label: 'This week' }; }
  }
}

/** Effective user-id scope: the viewer's scope, narrowed to a chosen team member's subtree. */
function scopeIds(req) {
  const u = req.user;
  let ids = scopeUserIds(u);
  const member = Number(req.query.member);
  if (member) {
    if (!inScope(u, member)) throw forbidden('That person is outside your team');
    const m = get('SELECT u.id, r.base FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? AND u.company_id = ?', member, u.company_id);
    if (!m) throw bad('Employee not found');
    ids = scopeUserIds({ type: 'company', id: m.id, base: m.base === 'admin' || m.base === 'director' || m.base === 'hr' ? 'manager' : m.base, company_id: u.company_id });
  }
  return ids;
}
const inList = (col, ids) => (ids === null ? { sql: '1=1', params: [] } : { sql: `${col} IN (${ids.map(() => '?').join(',') || 'NULL'})`, params: ids });

function leadsWhere(req, ids, alias = 'l') {
  const w = [`${alias}.company_id = ?`, `${alias}.deleted_at IS NULL`]; const p = [req.user.company_id];
  const s = inList(`${alias}.assignee_id`, ids); w.push(s.sql); p.push(...s.params);
  if (req.query.project) { w.push(`EXISTS (SELECT 1 FROM json_each(${alias}.project_ids) WHERE value = ?)`); p.push(Number(req.query.project)); }
  return { sql: w.join(' AND '), params: p };
}
function clientsWhere(req, ids, alias = 'c') {
  const w = [`${alias}.company_id = ?`, `${alias}.deleted_at IS NULL`]; const p = [req.user.company_id];
  if (ids !== null) { const q = ids.map(() => '?').join(',') || 'NULL'; w.push(`(${alias}.assignee_id IN (${q}) OR ${alias}.second_assignee_id IN (${q}))`); p.push(...ids, ...ids); }
  else { const s = clientScopeSql(req.user, alias); w.push(s.sql); p.push(...s.params); }
  if (req.query.project) { w.push(`${alias}.project_id = ?`); p.push(Number(req.query.project)); }
  return { sql: w.join(' AND '), params: p };
}
const closingStatuses = (cid) => companySettings(cid).leadStatuses.filter((s) => s.closes).map((s) => s.name);
const notIn = (col, list) => ({ sql: list.length ? `${col} NOT IN (${list.map(() => '?').join(',')})` : '1=1', params: list });
const n = (sql, ...p) => get(sql, ...p)?.n || 0;

function topPerformers(req, ids, rg) {
  const cw = clientsWhere(req, ids);
  const sales = all(`SELECT c.assignee_id id, u.name, COUNT(*) n, SUM(c.deal_value) v FROM clients c JOIN users u ON u.id = c.assignee_id
    WHERE ${cw.sql} AND c.status != 'Cancelled' AND date(COALESCE(c.token_date, c.created_at)) BETWEEN ? AND ? GROUP BY c.assignee_id ORDER BY n DESC, v DESC LIMIT 5`, ...cw.params, rg.from, rg.to);
  const lw = leadsWhere(req, ids);
  const converted = all(`SELECT h.by_user_id id, u.name, COUNT(DISTINCT h.lead_id) n FROM lead_status_history h JOIN leads l ON l.id = h.lead_id JOIN users u ON u.id = h.by_user_id
    WHERE ${lw.sql} AND h.to_status = 'Token received' AND date(h.created_at) BETWEEN ? AND ? GROUP BY h.by_user_id ORDER BY n DESC LIMIT 5`, ...lw.params, rg.from, rg.to);
  return { sales, converted };
}

function projectName(ids) {
  const first = json(ids, [])[0];
  return first ? get('SELECT name FROM projects WHERE id = ?', first)?.name || null : null;
}

// ---------- tabs ----------
function business(req) {
  const cid = req.user.company_id; const t = today(); const rg = rangeOf(req.query); const ids = scopeIds(req);
  const L = leadsWhere(req, ids); const open = notIn('l.status', closingStatuses(cid));
  const kpi = {
    totalLeads: n(`SELECT COUNT(*) n FROM leads l WHERE ${L.sql}`, ...L.params),
    newInRange: n(`SELECT COUNT(*) n FROM leads l WHERE ${L.sql} AND date(l.created_at) BETWEEN ? AND ?`, ...L.params, rg.from, rg.to),
    newToday: n(`SELECT COUNT(*) n FROM leads l WHERE ${L.sql} AND date(l.created_at) = ?`, ...L.params, t),
    followDueToday: n(`SELECT COUNT(*) n FROM leads l WHERE ${L.sql} AND ${open.sql} AND date(l.next_followup) = ?`, ...L.params, ...open.params, t),
    followOverdue: n(`SELECT COUNT(*) n FROM leads l WHERE ${L.sql} AND ${open.sql} AND date(l.next_followup) < ?`, ...L.params, ...open.params, t),
    followDone: n(`SELECT COUNT(DISTINCT a.lead_id) n FROM lead_activities a JOIN leads l ON l.id = a.lead_id WHERE ${L.sql}
      AND a.type IN ('call','visit','whatsapp','email','followup','note','status') AND date(a.created_at) BETWEEN ? AND ?`, ...L.params, rg.from, rg.to),
    callsToday: n(`SELECT COUNT(*) n FROM lead_activities a JOIN leads l ON l.id = a.lead_id WHERE ${L.sql} AND a.type = 'call' AND date(a.created_at) = ?`, ...L.params, t),
    visitsToday: n(`SELECT COUNT(*) n FROM leads l WHERE ${L.sql} AND date(l.site_visit_at) = ?`, ...L.params, t),
    visitsDoneToday: n(`SELECT COUNT(*) n FROM leads l WHERE ${L.sql} AND date(l.site_visit_at) = ? AND l.site_visit_status = 'Done'`, ...L.params, t),
    visitsScheduled: n(`SELECT COUNT(*) n FROM leads l WHERE ${L.sql} AND date(l.site_visit_at) BETWEEN ? AND ?`, ...L.params, rg.from, rg.to),
    visitsDone: n(`SELECT COUNT(*) n FROM leads l WHERE ${L.sql} AND date(l.site_visit_at) BETWEEN ? AND ? AND l.site_visit_status = 'Done'`, ...L.params, rg.from, rg.to),
  };
  const C = clientsWhere(req, ids);
  const sales = get(`SELECT COUNT(*) n, COALESCE(SUM(c.deal_value),0) v FROM clients c WHERE ${C.sql} AND c.status != 'Cancelled' AND date(COALESCE(c.token_date, c.created_at)) BETWEEN ? AND ?`, ...C.params, rg.from, rg.to);
  kpi.salesClosed = sales.n; kpi.salesValue = sales.v;
  const since = addDays(t, -90);
  const created90 = n(`SELECT COUNT(*) n FROM leads l WHERE ${L.sql} AND date(l.created_at) >= ?`, ...L.params, since);
  const conv90 = n(`SELECT COUNT(*) n FROM leads l WHERE ${L.sql} AND date(l.created_at) >= ? AND (l.status = 'Token received' OR l.token_status = 'Token received')`, ...L.params, since);
  kpi.conversionRate = created90 ? Math.round((conv90 / created90) * 1000) / 10 : 0;

  const visits = all(`SELECT l.id, l.name, l.mobile, l.project_ids, l.site_visit_at, l.site_visit_status, u.name assignee FROM leads l LEFT JOIN users u ON u.id = l.assignee_id
    WHERE ${L.sql} AND date(l.site_visit_at) = ? ORDER BY l.site_visit_at`, ...L.params, t).map((v) => ({ ...v, project: projectName(v.project_ids), project_ids: undefined }));
  const order = companySettings(cid).leadStatuses.map((s) => s.name);
  const fm = new Map(all(`SELECT l.status, COUNT(*) n FROM leads l WHERE ${L.sql} GROUP BY l.status`, ...L.params).map((x) => [x.status, x.n]));
  const funnel = [...order.map((s) => ({ label: s, value: fm.get(s) || 0 })), ...[...fm.keys()].filter((s) => !order.includes(s)).map((s) => ({ label: s, value: fm.get(s) }))];
  const sources = all(`SELECT COALESCE(l.source,'Other') label, COUNT(*) value FROM leads l WHERE ${L.sql} GROUP BY 1 ORDER BY 2 DESC`, ...L.params);
  return { range: rg, kpi, top: topPerformers(req, ids, rg), visits, funnel, sources, expenses: expenses(req, ids, rg) };
}

function expenses(req, ids, rg) {
  const s = inList('e.user_id', ids);
  const type = req.query.expenseType;
  const rows = all(`SELECT e.category label, SUM(e.amount) value, COUNT(*) n FROM expenses e WHERE e.company_id = ? AND ${s.sql}
    AND e.status NOT IN ('Rejected','Draft') AND e.date BETWEEN ? AND ? ${type ? 'AND e.category = ?' : ''} GROUP BY e.category ORDER BY value DESC`,
  req.user.company_id, ...s.params, rg.from, rg.to, ...(type ? [type] : []));
  return { total: rows.reduce((a, x) => a + x.value, 0), byType: rows, types: companySettings(req.user.company_id).expenseCategories.map((c) => c.name) };
}

function finance(req) {
  const fa = financeAccess(req.user);
  if (!fa.view) throw forbidden('Finance is visible only to roles granted in Settings → Finance access');
  const t = today(); const rg = rangeOf(req.query); const ids = scopeIds(req);
  const C = clientsWhere(req, ids);
  const booked = get(`SELECT COUNT(*) n, COALESCE(SUM(c.deal_value),0) v, COALESCE(SUM(c.token_amount),0) tk FROM clients c WHERE ${C.sql} AND c.status != 'Cancelled' AND date(COALESCE(c.token_date, c.created_at)) BETWEEN ? AND ?`, ...C.params, rg.from, rg.to);
  const active = all(`SELECT c.*, u.name assignee, p.name project FROM clients c LEFT JOIN users u ON u.id = c.assignee_id LEFT JOIN projects p ON p.id = c.project_id WHERE ${C.sql} AND c.status != 'Cancelled'`, ...C.params);
  const fin = financeSummaries(active);
  const tot = active.reduce((a, c) => { const f = fin[c.id]; a.np += f.netPayable; a.rec += f.received; a.pend += f.pending; a.od += f.overdue; return a; }, { np: 0, rec: 0, pend: 0, od: 0 });
  const kpi = { dealValue: booked.v, bookings: booked.n, tokenAmount: booked.tk, totalReceived: tot.rec, pending: tot.pend, overdue: tot.od, netPayable: tot.np, activeClients: active.length };

  const byId = new Map(active.map((c) => [c.id, c]));
  const dues = { today: [], week: [], overdue: [] };
  if (active.length) {
    const q = active.map(() => '?').join(',');
    const insts = all(`SELECT i.*, COALESCE((SELECT SUM(amount) FROM receipts r WHERE r.instalment_id = i.id),0) received FROM instalments i
      WHERE i.client_id IN (${q}) AND i.due_date <= ? ORDER BY i.due_date`, ...active.map((c) => c.id), addDays(t, 7));
    for (const i of insts) {
      const bal = i.amount - i.received; if (bal <= 0) continue;
      const c = byId.get(i.client_id);
      const row = { client_id: c.id, client: c.name, mobile: c.mobile, unit: [c.project, c.unit_label].filter(Boolean).join(' · '), instalment: i.label, instalment_id: i.id, due_date: i.due_date, amount: bal, assignee: c.assignee, status: instalmentStatus(i, t) };
      if (i.due_date < t) dues.overdue.push(row); else { dues.week.push(row); if (i.due_date === t) dues.today.push(row); }
    }
  }
  // collections: last 12 months
  const start = new Date(`${t}T00:00:00`); start.setMonth(start.getMonth() - 11); start.setDate(1);
  const cs = clientsWhere(req, ids);
  const rows = new Map(all(`SELECT substr(r.date,1,7) m, SUM(r.amount) v FROM receipts r JOIN clients c ON c.id = r.client_id WHERE ${cs.sql} AND r.date >= ? GROUP BY 1`, ...cs.params, isoD(start)).map((x) => [x.m, x.v]));
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const collections = [];
  for (let k = 0; k < 12; k++) { const d = new Date(start); d.setMonth(start.getMonth() + k); const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; collections.push({ label: `${MON[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`, value: rows.get(key) || 0 }); }
  kpi.collectedInRange = get(`SELECT COALESCE(SUM(r.amount),0) v FROM receipts r JOIN clients c ON c.id = r.client_id WHERE ${cs.sql} AND r.date BETWEEN ? AND ?`, ...cs.params, rg.from, rg.to).v;
  const financiers = all(`SELECT COALESCE(NULLIF(c.financier_name,''),'Self-funded') name, COUNT(*) clients, SUM(COALESCE(c.loan_sanctioned,0)) sanctioned, SUM(COALESCE(c.loan_disbursed,0)) disbursed
    FROM clients c WHERE ${C.sql} AND c.status != 'Cancelled' GROUP BY 1 ORDER BY (name = 'Self-funded'), sanctioned DESC`, ...C.params)
    .map((f) => (f.name === 'Self-funded' ? { ...f, sanctioned: null, disbursed: null, pending: null } : { ...f, pending: Math.max(0, f.sanctioned - f.disbursed) }));
  return { range: rg, kpi, dues, collections, financiers };
}

function attendanceToday(cid, ids) {
  const t = today(); const s = inList('u.id', ids);
  const mustMark = companySettings(cid).attendancePolicy?.mustMark || ['manager', 'tl', 'executive', 'hr'];
  const people = all(`SELECT u.id, u.name, u.photo, r.base, r.name role, a.type, a.check_in, a.check_out, a.late, a.location, a.marked_by_name,
      (SELECT 1 FROM leaves lv WHERE lv.user_id = u.id AND lv.status = 'Approved' AND ? BETWEEN lv.from_date AND lv.to_date LIMIT 1) on_leave
    FROM users u JOIN roles r ON r.id = u.role_id LEFT JOIN attendance a ON a.user_id = u.id AND a.date = ?
    WHERE u.company_id = ? AND u.status = 'Active' AND u.deleted_at IS NULL AND ${s.sql} ORDER BY u.name`, t, t, cid, ...s.params);
  return people.map((p) => {
    let state = p.type || (p.on_leave ? 'On leave' : mustMark.includes(p.base) ? 'Not marked' : 'Not required');
    if (p.type === 'Present' && p.late) state = 'Late';
    return { ...p, state, mustMark: mustMark.includes(p.base) };
  });
}

function pendingApprovals(req, ids) {
  const cid = req.user.company_id;
  const exclSelf = ['admin', 'director'].includes(req.user.base) ? '' : 'AND x.user_id != ?';
  const sp = ['admin', 'director'].includes(req.user.base) ? [] : [req.user.id];
  const s = inList('x.user_id', ids);
  const leaves = all(`SELECT x.id, x.type, x.from_date, x.to_date, x.days, u.name who, m.name approver FROM leaves x JOIN users u ON u.id = x.user_id LEFT JOIN users m ON m.id = u.manager_id
    WHERE x.company_id = ? AND x.status = 'Pending' AND ${s.sql} ${exclSelf} ORDER BY x.created_at`, cid, ...s.params, ...sp)
    .map((x) => ({ kind: 'Leave', id: x.id, from: x.who, details: `${x.type} · ${x.from_date === x.to_date ? x.from_date : `${x.from_date} → ${x.to_date}`} (${x.days} d)`, approver: x.approver, link: '/leave' }));
  const exp = all(`SELECT x.id, x.category, x.amount, u.name who, m.name approver FROM expenses x JOIN users u ON u.id = x.user_id LEFT JOIN users m ON m.id = u.manager_id
    WHERE x.company_id = ? AND x.status = 'Submitted' AND ${s.sql} ${exclSelf} ORDER BY x.date`, cid, ...s.params, ...sp)
    .map((x) => ({ kind: 'Expense', id: x.id, from: x.who, details: `${x.category} · ₹ ${x.amount.toLocaleString('en-IN')}`, amount: x.amount, approver: x.approver, link: '/expenses' }));
  const reqs = can(req.user, 'requests', 'approve') ? all(`SELECT x.id, x.category, x.description, x.amount, u.name who FROM admin_requests x JOIN users u ON u.id = x.user_id
    WHERE x.company_id = ? AND x.status = 'Pending' AND ${s.sql} ${exclSelf} ORDER BY x.created_at`, cid, ...s.params, ...sp)
    .map((x) => ({ kind: 'Request', id: x.id, from: x.who, details: `${x.category}${x.description ? ` · ${x.description}` : ''}${x.amount ? ` · ₹ ${x.amount.toLocaleString('en-IN')}` : ''}`, approver: 'Director / Admin', link: '/requests' })) : [];
  return { items: [...leaves, ...exp, ...reqs], counts: { leave: leaves.length, expense: exp.length, request: reqs.length } };
}

function employee(req) {
  const cid = req.user.company_id; const rg = rangeOf(req.query); const ids = scopeIds(req);
  const att = attendanceToday(cid, ids);
  const breakdown = {};
  for (const p of att) breakdown[p.base] = (breakdown[p.base] || 0) + 1;
  const approvals = pendingApprovals(req, ids);
  // attendance this week, Mon → today
  const t = today(); const d = new Date(`${t}T00:00:00`); const dow = (d.getDay() + 6) % 7;
  const s = inList('a.user_id', ids); const week = [];
  for (let k = 0; k <= dow; k++) {
    const dd = new Date(d); dd.setDate(d.getDate() - dow + k); const day = isoD(dd);
    week.push({ label: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][k], date: day, value: n(`SELECT COUNT(*) n FROM attendance a WHERE a.company_id = ? AND a.date = ? AND a.type IN ('Present','Half day') AND ${s.sql}`, cid, day, ...s.params) });
  }
  return {
    range: rg,
    kpi: {
      total: att.length, breakdown: Object.fromEntries(Object.entries(breakdown).map(([k, v]) => [BASE_ROLES[k] || k, v])),
      present: att.filter((p) => ['Present', 'Late', 'Half day'].includes(p.state)).length, late: att.filter((p) => p.state === 'Late').length,
      absent: att.filter((p) => p.state === 'Absent').length, notMarked: att.filter((p) => p.state === 'Not marked').length,
      onLeave: att.filter((p) => p.state === 'On leave').length, pendingLeave: approvals.counts.leave,
    },
    top: topPerformers(req, ids, rg), week, approvals: approvals.items,
  };
}

function team(req) {
  const cid = req.user.company_id; const t = today(); const rg = rangeOf(req.query); const ids = scopeIds(req);
  const L = leadsWhere(req, ids); const open = notIn('l.status', closingStatuses(cid));
  const C = clientsWhere(req, ids);
  const members = all(`SELECT u.id, u.name, u.photo, u.manager_id, u.monthly_target, r.base, r.name role FROM users u JOIN roles r ON r.id = u.role_id
    WHERE u.company_id = ? AND u.deleted_at IS NULL AND u.status = 'Active' AND ${inList('u.id', ids).sql} AND u.id != ? ORDER BY CASE r.base WHEN 'manager' THEN 0 WHEN 'tl' THEN 1 ELSE 2 END, u.name`,
  cid, ...inList('u.id', ids).params, req.user.id);
  const att = new Map(attendanceToday(cid, ids).map((p) => [p.id, p.state]));
  const proj = req.query.project ? ` AND EXISTS (SELECT 1 FROM json_each(l.project_ids) WHERE value = ${Number(req.query.project)})` : '';
  const rows = members.map((m) => {
    const sub = m.base === 'tl' || m.base === 'manager' ? scopeUserIds({ type: 'company', id: m.id, base: m.base, company_id: cid }) : [m.id];
    const ql = sub.map(() => '?').join(',');
    return {
      ...m,
      leads: n(`SELECT COUNT(*) n FROM leads l WHERE l.company_id = ? AND l.deleted_at IS NULL AND l.assignee_id IN (${ql})${proj}`, cid, ...sub),
      calls: n(`SELECT COUNT(*) n FROM lead_activities a WHERE a.company_id = ? AND a.type = 'call' AND date(a.created_at) = ? AND a.by_user_id = ?`, cid, t, m.id),
      visits: n(`SELECT COUNT(*) n FROM leads l WHERE l.company_id = ? AND l.deleted_at IS NULL AND l.assignee_id IN (${ql}) AND l.site_visit_status = 'Done' AND date(l.site_visit_at) BETWEEN ? AND ?${proj}`, cid, ...sub, rg.from, rg.to),
      sales: n(`SELECT COUNT(*) n FROM clients c WHERE c.company_id = ? AND c.deleted_at IS NULL AND c.status != 'Cancelled' AND c.assignee_id IN (${ql}) AND date(COALESCE(c.token_date, c.created_at)) BETWEEN ? AND ?`, cid, ...sub, rg.from, rg.to),
      today: att.get(m.id) || 'Not marked',
    };
  });
  const sales = get(`SELECT COUNT(*) n FROM clients c WHERE ${C.sql} AND c.status != 'Cancelled' AND date(COALESCE(c.token_date, c.created_at)) BETWEEN ? AND ?`, ...C.params, rg.from, rg.to).n;
  const target = ids === null ? 0 : get(`SELECT COALESCE(SUM(monthly_target),0) n FROM users WHERE id IN (${ids.map(() => '?').join(',')}) AND status = 'Active'`, ...ids).n;
  const tls = rows.filter((x) => x.base === 'tl').length; const execs = rows.filter((x) => x.base === 'executive').length;
  return {
    range: rg,
    kpi: {
      leads: n(`SELECT COUNT(*) n FROM leads l WHERE ${L.sql}`, ...L.params), tls, execs,
      followDueToday: n(`SELECT COUNT(*) n FROM leads l WHERE ${L.sql} AND ${open.sql} AND date(l.next_followup) = ?`, ...L.params, ...open.params, t),
      followOverdue: n(`SELECT COUNT(*) n FROM leads l WHERE ${L.sql} AND ${open.sql} AND date(l.next_followup) < ?`, ...L.params, ...open.params, t),
      visitsToday: n(`SELECT COUNT(*) n FROM leads l WHERE ${L.sql} AND date(l.site_visit_at) = ?`, ...L.params, t),
      visitsDoneToday: n(`SELECT COUNT(*) n FROM leads l WHERE ${L.sql} AND date(l.site_visit_at) = ? AND l.site_visit_status = 'Done'`, ...L.params, t),
      sales, target,
      unassigned: ['admin', 'director', 'manager'].includes(req.user.base) ? n('SELECT COUNT(*) n FROM leads WHERE company_id = ? AND deleted_at IS NULL AND assignee_id IS NULL', cid) : 0,
    },
    leadsLabel: tls ? `${tls} TL${tls === 1 ? '' : 's'} · ${execs} Executive${execs === 1 ? '' : 's'}` : `${execs} Executive${execs === 1 ? '' : 's'}`,
    members: rows, top: topPerformers(req, ids, rg), approvals: pendingApprovals(req, ids).items,
  };
}

function personal(req) {
  const u = req.user; const cid = u.company_id; const t = today(); const ids = [u.id];
  const L = leadsWhere(req, ids); const open = notIn('l.status', closingStatuses(cid));
  const monthFrom = `${t.slice(0, 8)}01`; const wk = rangeOf({ range: 'week' });
  const me = get('SELECT monthly_target FROM users WHERE id = ?', u.id);
  const calls = (day) => n("SELECT COUNT(*) n FROM lead_activities WHERE company_id = ? AND by_user_id = ? AND type = 'call' AND date(created_at) = ?", cid, u.id, day);
  const kpi = {
    callsToday: calls(t), callsYesterday: calls(addDays(t, -1)),
    followDueToday: n(`SELECT COUNT(*) n FROM leads l WHERE ${L.sql} AND ${open.sql} AND date(l.next_followup) = ?`, ...L.params, ...open.params, t),
    followOverdue: n(`SELECT COUNT(*) n FROM leads l WHERE ${L.sql} AND ${open.sql} AND date(l.next_followup) < ?`, ...L.params, ...open.params, t),
    visitsToday: n(`SELECT COUNT(*) n FROM leads l WHERE ${L.sql} AND date(l.site_visit_at) = ?`, ...L.params, t),
    visitsDoneToday: n(`SELECT COUNT(*) n FROM leads l WHERE ${L.sql} AND date(l.site_visit_at) = ? AND l.site_visit_status = 'Done'`, ...L.params, t),
    visitsWeek: n(`SELECT COUNT(*) n FROM leads l WHERE ${L.sql} AND l.site_visit_status = 'Done' AND date(l.site_visit_at) BETWEEN ? AND ?`, ...L.params, wk.from, wk.to),
    salesMonth: n("SELECT COUNT(*) n FROM clients WHERE company_id = ? AND deleted_at IS NULL AND status != 'Cancelled' AND assignee_id = ? AND date(COALESCE(token_date, created_at)) >= ?", cid, u.id, monthFrom),
    target: me?.monthly_target || 0,
    myLeads: n(`SELECT COUNT(*) n FROM leads l WHERE ${L.sql} AND ${open.sql}`, ...L.params, ...open.params),
  };
  const followups = all(`SELECT l.id, l.name, l.mobile, l.status, l.priority, l.next_followup, l.project_ids, l.site_visit_at FROM leads l
    WHERE ${L.sql} AND ${open.sql} AND date(l.next_followup) <= ? ORDER BY l.next_followup LIMIT 25`, ...L.params, ...open.params, t)
    .map((x) => ({ ...x, project: projectName(x.project_ids), project_ids: undefined }));
  const upcoming = all(`SELECT l.id, l.name, l.mobile, l.status, l.next_followup, l.project_ids FROM leads l
    WHERE ${L.sql} AND ${open.sql} AND date(l.next_followup) > ? ORDER BY l.next_followup LIMIT 5`, ...L.params, ...open.params, t)
    .map((x) => ({ ...x, project: projectName(x.project_ids), project_ids: undefined }));
  const attendance = get('SELECT * FROM attendance WHERE user_id = ? AND date = ?', u.id, t) || null;
  const mustMark = (companySettings(cid).attendancePolicy?.mustMark || []).includes(u.base);
  const dues = financeAccess(u).view ? [] : [];
  return { kpi, followups, upcoming, attendance, mustMark, dues };
}

function hr(req) {
  const u = req.user; const cid = u.company_id; const t = today();
  const att = attendanceToday(cid, null).filter((p) => p.mustMark);
  const walkins = all(`SELECT a.*, p.name project, m.name met_with_name, l.name lead_name FROM appointments a LEFT JOIN projects p ON p.id = a.project_id
    LEFT JOIN users m ON m.id = a.met_with LEFT JOIN leads l ON l.id = a.lead_id WHERE a.company_id = ? AND date(a.in_time) = ? ORDER BY a.in_time DESC`, cid, t);
  const recent = walkins.length ? walkins : all(`SELECT a.*, p.name project, m.name met_with_name, l.name lead_name FROM appointments a LEFT JOIN projects p ON p.id = a.project_id
    LEFT JOIN users m ON m.id = a.met_with LEFT JOIN leads l ON l.id = a.lead_id WHERE a.company_id = ? ORDER BY a.in_time DESC LIMIT 6`, cid);
  const myReqs = all("SELECT id, category, description, amount, status, created_at FROM admin_requests WHERE user_id = ? AND status = 'Pending' ORDER BY created_at DESC", u.id);
  return {
    kpi: {
      mustMark: att.length, present: att.filter((p) => ['Present', 'Late', 'Half day'].includes(p.state)).length,
      notMarked: att.filter((p) => p.state === 'Not marked').length, late: att.filter((p) => p.state === 'Late').length,
      onLeave: att.filter((p) => p.state === 'On leave').length, absent: att.filter((p) => p.state === 'Absent').length,
      walkins: walkins.length, converted: walkins.filter((w) => w.lead_id).length, myOpenRequests: myReqs.length,
      pendingLeave: n("SELECT COUNT(*) n FROM leaves WHERE company_id = ? AND status = 'Pending'", cid),
      shiftStart: companySettings(cid).attendancePolicy?.shiftStart || '09:30',
    },
    people: att, appointments: recent, appointmentsAreToday: walkins.length > 0, myRequests: myReqs,
  };
}

const TABS = { business, finance, employee, team, personal, hr };

function allowedTabs(u) {
  const fa = financeAccess(u).view;
  if (u.base === 'executive') return ['personal'];
  if (u.base === 'hr') return ['hr', ...(can(u, 'employees') ? ['employee'] : [])];
  if (u.base === 'manager' || u.base === 'tl') return ['team', 'business', ...(fa ? ['finance'] : []), 'employee'];
  return ['business', ...(fa ? ['finance'] : []), 'employee'];
}

r.get('/config', h((req, res) => {
  const u = req.user; const ids = scopeUserIds(u);
  const members = all(`SELECT u.id, u.name, r.base FROM users u JOIN roles r ON r.id = u.role_id WHERE u.company_id = ? AND u.deleted_at IS NULL AND u.status = 'Active'
    AND r.base IN ('manager','tl','executive') ${ids === null ? '' : `AND u.id IN (${ids.map(() => '?').join(',')})`} AND u.id != ? ORDER BY u.name`, u.company_id, ...(ids || []), u.id);
  const tabs = allowedTabs(u);
  res.json({ tabs, defaultTab: tabs[0], members: ['executive', 'hr'].includes(u.base) ? [] : members, scopeNote: scopeNote(u) });
}));

function scopeNote(u) {
  if (!['manager', 'tl'].includes(u.base)) return null;
  const direct = all('SELECT name FROM users WHERE manager_id = ? AND deleted_at IS NULL AND status = \'Active\' ORDER BY name', u.id).map((x) => x.name);
  return direct.length ? `Data scope: own + ${direct.length > 3 ? `${direct.slice(0, 3).join(', ')} and ${direct.length - 3} more` : direct.join(', ')}${u.base === 'manager' ? '’s teams' : ''}.` : 'Data scope: your own records.';
}

r.get('/export/:tab', h((req, res) => {
  const tab = req.params.tab;
  if (!allowedTabs(req.user).includes(tab) || !TABS[tab]) throw forbidden();
  const d = TABS[tab](req);
  const rows = [];
  const push = (section, metric, value) => rows.push({ section, metric, value });
  push('Period', d.range?.label || 'Today', d.range ? `${d.range.from} to ${d.range.to}` : today());
  for (const [k, v] of Object.entries(d.kpi || {})) if (typeof v !== 'object') push('KPI', k, v);
  if (d.funnel) d.funnel.forEach((x) => push('Lead funnel', x.label, x.value));
  if (d.sources) d.sources.forEach((x) => push('Leads by source', x.label, x.value));
  if (d.top) { d.top.sales.forEach((x) => push('Top · sales closed', x.name, x.n)); d.top.converted.forEach((x) => push('Top · leads converted', x.name, x.n)); }
  if (d.expenses) d.expenses.byType.forEach((x) => push('Expenses', x.label, x.value));
  if (d.collections) d.collections.forEach((x) => push('Collections', x.label, x.value));
  if (d.financiers) d.financiers.forEach((x) => push('Financier', x.name, `${x.clients} clients · sanctioned ${x.sanctioned ?? '—'} · disbursed ${x.disbursed ?? '—'}`));
  if (d.dues) [...d.dues.overdue, ...d.dues.week].forEach((x) => push('Dues', `${x.client} · ${x.instalment}`, `${x.amount} due ${x.due_date}`));
  if (d.members) d.members.forEach((x) => push('Team', x.name, `leads ${x.leads} · calls today ${x.calls} · visits ${x.visits} · sales ${x.sales} · ${x.today}`));
  if (d.approvals) d.approvals.forEach((x) => push('Pending approvals', `${x.kind} · ${x.from}`, x.details));
  audit(req, 'export', 'dashboard', null, { tab });
  sendCsv(res, `dashboard-${tab}-${today()}.csv`, toCsv(rows, [{ label: 'Section', key: 'section' }, { label: 'Metric', key: 'metric' }, { label: 'Value', key: 'value' }]));
}));

/** Reception / HR (or Admin) marks attendance for someone from the front-desk dashboard. Logged with the marker. */
r.post('/hr/mark', h((req, res) => {
  const u = req.user;
  if (!can(u, 'attendance', 'add') || !['hr', 'admin', 'director'].includes(u.base)) throw forbidden('Only Reception / HR or Admin can mark attendance for others');
  if (u.readOnly) throw forbidden('Read-only');
  const { user_id: uid, type } = req.body || {};
  if (!['Present', 'Absent', 'Half day', 'On leave', 'Week off', 'Holiday'].includes(type)) throw bad('Pick an attendance type');
  const e = get("SELECT id, name FROM users WHERE id = ? AND company_id = ? AND deleted_at IS NULL AND status = 'Active'", uid, u.company_id);
  if (!e) throw bad('Employee not found');
  const t = today(); const now = new Date(); const time = `${t} ${pad(now.getHours())}:${pad(now.getMinutes())}:00`;
  const policy = companySettings(u.company_id).attendancePolicy || {};
  const [sh, sm] = String(policy.shiftStart || '09:30').split(':').map(Number);
  const late = ['Present', 'Half day'].includes(type) && now.getHours() * 60 + now.getMinutes() > sh * 60 + sm + Number(policy.lateAfterMinutes || 15) ? 1 : 0;
  const cur = get('SELECT * FROM attendance WHERE user_id = ? AND date = ?', e.id, t);
  const row = { type, check_in: ['Present', 'Half day'].includes(type) ? cur?.check_in || time : null, late, marked_by: u.id, marked_by_name: u.name, location: cur?.location || 'Marked at front desk' };
  if (cur) update('attendance', cur.id, row); else insert('attendance', { company_id: u.company_id, user_id: e.id, date: t, ...row });
  audit(req, 'mark_attendance', 'user', e.id, { type, for: e.name });
  res.json({ ok: true });
}));

r.get('/:tab', h((req, res) => {
  const tab = req.params.tab;
  if (!TABS[tab]) throw bad('Unknown dashboard');
  if (!allowedTabs(req.user).includes(tab)) throw forbidden('This dashboard is not available for your role');
  res.json(TABS[tab](req));
}));

export default r;
