// Role-based access control: modules × actions, plus hierarchy data scope (PRD §3, §8).
import { all, get, json } from '../db.js';

export const MODULES = [
  'dashboard', 'projects', 'leads', 'clients', 'finance', 'employees', 'attendance', 'leave',
  'expenses', 'requests', 'tickets', 'settings', 'subscription', 'impersonation', 'audit',
];
export const ACTIONS = ['view', 'add', 'edit', 'delete', 'export', 'assign', 'share', 'approve'];

export const BASE_ROLES = {
  admin: 'Admin', director: 'Director', manager: 'Manager', tl: 'Team Leader', executive: 'Sales Executive', hr: 'Reception / HR',
};

const ALL = ['view', 'add', 'edit', 'delete', 'export', 'assign', 'share', 'approve'];
/** Default permission matrix (PRD §8). Data scope is applied separately. */
export const DEFAULT_PERMISSIONS = {
  admin: {
    dashboard: ['view'], projects: ALL, leads: ALL, clients: ALL, finance: ['view', 'edit', 'share'],
    employees: ALL, attendance: ['view', 'edit', 'add'], leave: ['view', 'approve'], expenses: ['view', 'add', 'approve', 'export'],
    requests: ['view', 'add', 'approve'], tickets: ['view', 'add'], settings: ALL, subscription: ALL, impersonation: ['view'], audit: ['view'],
  },
  director: {
    dashboard: ['view'], projects: ['view', 'add', 'edit', 'delete', 'export', 'share'], leads: ALL, clients: ALL, finance: ['view', 'edit', 'share'],
    employees: ['view', 'add', 'edit', 'delete', 'export'], attendance: ['view', 'edit', 'add'], leave: ['view', 'approve'],
    expenses: ['view', 'add', 'approve', 'export'], requests: ['view', 'add', 'approve'], tickets: ['view', 'add'],
    settings: ['view', 'edit', 'add'], subscription: ALL, impersonation: [], audit: ['view'],
  },
  manager: {
    dashboard: ['view'], projects: ['view', 'share'], leads: ['view', 'add', 'edit', 'export', 'assign', 'share'],
    clients: ['view', 'edit', 'export', 'assign', 'share'], finance: ['view'], employees: ['view'],
    attendance: ['view', 'add'], leave: ['view', 'add', 'approve'], expenses: ['view', 'add', 'approve'],
    requests: ['view', 'add', 'approve'], tickets: ['view', 'add'],
  },
  tl: {
    dashboard: ['view'], projects: ['view', 'share'], leads: ['view', 'add', 'edit', 'assign', 'share'],
    clients: ['view', 'edit', 'share'], finance: [], employees: ['view'], attendance: ['view', 'add'],
    leave: ['view', 'add', 'approve'], expenses: ['view', 'add'], requests: ['view', 'add'], tickets: ['view', 'add'],
  },
  executive: {
    dashboard: ['view'], projects: ['view', 'share'], leads: ['view', 'add', 'edit', 'share'], clients: ['view', 'edit', 'share'],
    finance: [], employees: [], attendance: ['view', 'add'], leave: ['view', 'add'], expenses: ['view', 'add'],
    requests: ['view', 'add'], tickets: [],
  },
  hr: {
    dashboard: ['view'], projects: ['view'], leads: ['view', 'add', 'assign'], clients: [], finance: [],
    employees: ['view', 'add', 'edit'], attendance: ['view', 'add', 'edit'], leave: ['view', 'add'],
    expenses: ['view', 'add'], requests: ['view', 'add'], tickets: ['view', 'add'],
  },
};

/** Roles that must mark attendance / can apply leave by default. */
export const MARKS_ATTENDANCE = (base) => !['admin', 'director'].includes(base);

/** Effective permissions for a company user: role.permissions (custom) over default for its base. */
export function permissionsFor(role) {
  const custom = json(role?.permissions, {});
  const base = DEFAULT_PERMISSIONS[role?.base] || {};
  const out = {};
  for (const m of MODULES) out[m] = Array.isArray(custom[m]) ? custom[m] : base[m] || [];
  return out;
}

export function can(user, module, action = 'view') {
  if (!user) return false;
  if (user.type === 'platform') return true;
  return (user.permissions?.[module] || []).includes(action);
}

/**
 * Hierarchy data scope (PRD §8): returns null for "everything in the company",
 * otherwise an array of user ids whose records the user may see.
 */
export function scopeUserIds(user) {
  if (!user || user.type !== 'company') return [];
  const base = user.base;
  if (base === 'admin' || base === 'director' || base === 'hr') return null;
  if (base === 'executive') return [user.id];
  // manager / tl: self + everyone in reporting tree
  const rows = all('SELECT id, manager_id FROM users WHERE company_id = ? AND deleted_at IS NULL', user.company_id);
  const children = new Map();
  for (const r of rows) {
    if (!children.has(r.manager_id)) children.set(r.manager_id, []);
    children.get(r.manager_id).push(r.id);
  }
  const out = [user.id];
  const stack = [user.id];
  while (stack.length) {
    const id = stack.pop();
    for (const c of children.get(id) || []) { out.push(c); stack.push(c); }
  }
  return out;
}

/** SQL fragment restricting a column to the user's scope. Returns { sql, params }. */
export function scopeSql(user, column) {
  const ids = scopeUserIds(user);
  if (ids === null) return { sql: '1=1', params: [] };
  return { sql: `${column} IN (${ids.map(() => '?').join(',') || 'NULL'})`, params: ids };
}

export function inScope(user, userId) {
  const ids = scopeUserIds(user);
  return ids === null || ids.includes(Number(userId));
}

/** Everyone above a user in the reporting chain (manager, manager's manager, …). */
export function reportingChain(userId) {
  const out = [];
  let cur = get('SELECT manager_id FROM users WHERE id = ?', userId);
  const seen = new Set();
  while (cur?.manager_id && !seen.has(cur.manager_id)) {
    seen.add(cur.manager_id);
    out.push(cur.manager_id);
    cur = get('SELECT manager_id FROM users WHERE id = ?', cur.manager_id);
  }
  return out;
}

/** Ids of active Admin + Director users of a company. */
export function adminIds(companyId) {
  return all(
    `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
     WHERE u.company_id = ? AND r.base IN ('admin','director') AND u.status = 'Active' AND u.deleted_at IS NULL`, companyId,
  ).map((r) => r.id);
}
