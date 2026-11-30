// Client scope + finance calculations shared by clients and dashboard routes (PRD §6.5, §6.6, §8).
import { all, get, json } from '../db.js';
import { companySettings, today, addDays } from './common.js';
import { scopeUserIds, can } from './rbac.js';

/** SQL restricting clients (alias) to the user's scope: either assignee within the user's tree. */
export function clientScopeSql(user, alias = 'c') {
  const ids = scopeUserIds(user);
  if (ids === null) return { sql: '1=1', params: [] };
  const q = ids.map(() => '?').join(',') || 'NULL';
  return { sql: `(${alias}.assignee_id IN (${q}) OR ${alias}.second_assignee_id IN (${q}))`, params: [...ids, ...ids] };
}

/** Finance access per Settings → Finance access. Admin/Director always have full access. */
export function financeAccess(user) {
  const fa = companySettings(user.company_id).financeAccess || {};
  const full = ['admin', 'director'].includes(user.base);
  const view = full || ((fa.roles || []).includes(user.base) && can(user, 'finance', 'view'));
  return {
    view,
    edit: view && (full || (fa.edit || []).includes(user.base)),
    share: view && (full || (fa.share || []).includes(user.base)),
  };
}

export function chargesTotal(c) {
  return (json(c.other_charges, []) || []).reduce((a, x) => a + (Number(x.amount) || 0), 0);
}
export function netPayable(c) {
  return Math.max(0, (Number(c.deal_value) || 0) + chargesTotal(c) - (Number(c.discount) || 0));
}

export function instalmentStatus(i, t = today()) {
  if (i.received >= i.amount) return 'Paid';
  if (i.due_date < t) return 'Overdue';
  if (i.received > 0) return 'Partly paid';
  if (i.due_date === t) return 'Due today';
  if (i.due_date <= addDays(t, 7)) return 'Due';
  return 'Upcoming';
}

/**
 * Finance summary for many clients at once: { [clientId]: { netPayable, received, pending, overdue, nextDue } }.
 * Overdue = unpaid balance of instalments whose due date has passed.
 */
export function financeSummaries(clients) {
  const out = {};
  if (!clients.length) return out;
  const ids = clients.map((c) => c.id);
  const q = ids.map(() => '?').join(',');
  const received = new Map(all(`SELECT client_id, SUM(amount) s FROM receipts WHERE client_id IN (${q}) GROUP BY client_id`, ...ids).map((r) => [r.client_id, r.s]));
  const insts = all(`SELECT i.*, COALESCE((SELECT SUM(amount) FROM receipts r WHERE r.instalment_id = i.id), 0) AS received
    FROM instalments i WHERE i.client_id IN (${q}) ORDER BY i.due_date, i.sort`, ...ids);
  const byClient = new Map();
  for (const i of insts) { if (!byClient.has(i.client_id)) byClient.set(i.client_id, []); byClient.get(i.client_id).push(i); }
  const t = today();
  for (const c of clients) {
    const np = netPayable(c);
    const rec = received.get(c.id) || 0;
    const list = byClient.get(c.id) || [];
    let overdue = 0; let nextDue = null;
    for (const i of list) {
      const bal = Math.max(0, i.amount - i.received);
      if (bal <= 0) continue;
      if (i.due_date < t) overdue += bal;
      else if (!nextDue) nextDue = { date: i.due_date, amount: bal, label: i.label };
    }
    const cancelled = c.status === 'Cancelled';
    out[c.id] = { netPayable: np, received: rec, pending: cancelled ? 0 : Math.max(0, np - rec), overdue: cancelled ? 0 : overdue, nextDue: cancelled ? null : nextDue };
  }
  return out;
}

export function financeSummary(client) { return financeSummaries([client])[client.id]; }

export function clientInstalments(clientId) {
  const t = today();
  return all(`SELECT i.*, COALESCE((SELECT SUM(amount) FROM receipts r WHERE r.instalment_id = i.id), 0) AS received
    FROM instalments i WHERE i.client_id = ? ORDER BY i.due_date, i.sort, i.id`, clientId).map((i) => ({ ...i, status: instalmentStatus(i, t), balance: Math.max(0, i.amount - i.received) }));
}

export const userName = (id) => (id ? get('SELECT name FROM users WHERE id = ?', id)?.name || null : null);
