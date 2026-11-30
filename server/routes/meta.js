// Lookup data for dropdowns/filters (employees, projects, roles, master lists). Shared by every module.
import { Router } from 'express';
import { requireAuth } from '../lib/auth.js';
import { h, all, json, companySettings, getSettingSafe } from '../lib/common-meta.js';
import { scopeUserIds, scopeSql, can, BASE_ROLES } from '../lib/rbac.js';

const r = Router();

r.get('/company', requireAuth('company'), h((req, res) => {
  const cid = req.user.company_id;
  const settings = companySettings(cid);
  const employees = all(`SELECT u.id, u.name, u.mobile, u.emp_code, u.manager_id, u.status, u.photo, r.name AS role, r.base
    FROM users u JOIN roles r ON r.id = u.role_id WHERE u.company_id = ? AND u.deleted_at IS NULL ORDER BY u.name`, cid);
  const scope = scopeUserIds(req.user);
  const projects = all('SELECT id, name, status, city, rera FROM projects WHERE company_id = ? AND deleted_at IS NULL ORDER BY name', cid);
  const roles = all("SELECT id, name, base, status FROM roles WHERE company_id = ? ORDER BY id", cid);
  res.json({
    settings, employees, projects, roles, baseRoles: BASE_ROLES,
    // employees the current user may assign work to (own reporting tree; everyone for Admin/Director/HR)
    assignable: employees.filter((e) => e.status === 'Active' && (scope === null || scope.includes(e.id))).map((e) => e.id),
  });
}));

r.get('/platform', requireAuth('platform'), h((_req, res) => {
  res.json({
    plans: all('SELECT id, name, type, status FROM plans ORDER BY id'),
    users: all("SELECT id, name, designation FROM platform_users WHERE deleted_at IS NULL AND status = 'Active' ORDER BY name"),
    roles: all('SELECT id, name FROM platform_roles ORDER BY id'),
    ticketStatuses: (getSettingSafe('ticket_statuses', []) || []).filter((s) => s.active).map((s) => s.name),
    themes: getSettingSafe('themes', []),
    companies: all('SELECT id, name FROM companies WHERE deleted_at IS NULL ORDER BY name'),
  });
}));

/** Global search (top bar): leads, clients, projects, employees within the user's data scope. */
r.get('/search', requireAuth('company'), h((req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ leads: [], clients: [], projects: [], employees: [] });
  const cid = req.user.company_id; const like = `%${q}%`; const dq = `%${q.replace(/\D/g, '') || '~'}%`;
  const out = { leads: [], clients: [], projects: [], employees: [] };
  if (can(req.user, 'leads')) {
    const sc = scopeSql(req.user, 'assignee_id');
    out.leads = all(`SELECT id, name, mobile, status FROM leads WHERE company_id = ? AND deleted_at IS NULL AND (${sc.sql}${req.user.base === 'executive' ? '' : ' OR assignee_id IS NULL'})
      AND (name LIKE ? OR replace(mobile,' ','') LIKE ? OR email LIKE ?) ORDER BY updated_at DESC LIMIT 6`, cid, ...sc.params, like, dq, like);
  }
  if (can(req.user, 'clients')) {
    const ids = scopeUserIds(req.user);
    const sc = ids === null ? { sql: '1=1', params: [] } : { sql: `(assignee_id IN (${ids.map(() => '?').join(',')}) OR second_assignee_id IN (${ids.map(() => '?').join(',')}))`, params: [...ids, ...ids] };
    out.clients = all(`SELECT id, name, mobile, unit_label, status FROM clients WHERE company_id = ? AND deleted_at IS NULL AND ${sc.sql}
      AND (name LIKE ? OR replace(mobile,' ','') LIKE ?) ORDER BY id DESC LIMIT 5`, cid, ...sc.params, like, dq);
  }
  if (can(req.user, 'projects')) out.projects = all('SELECT id, name, city, status FROM projects WHERE company_id = ? AND deleted_at IS NULL AND (name LIKE ? OR city LIKE ? OR rera LIKE ?) LIMIT 4', cid, like, like, like);
  if (can(req.user, 'employees')) {
    const sc = scopeSql(req.user, 'id');
    out.employees = all(`SELECT id, name, emp_code, mobile FROM users WHERE company_id = ? AND deleted_at IS NULL AND ${sc.sql} AND (name LIKE ? OR emp_code LIKE ? OR replace(mobile,' ','') LIKE ?) LIMIT 4`, cid, ...sc.params, like, like, dq);
  }
  res.json(out);
}));

r.get('/sa-search', requireAuth('platform'), h((req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ customers: [], tickets: [] });
  const like = `%${q}%`;
  res.json({
    customers: all('SELECT id, name, city, status FROM companies WHERE deleted_at IS NULL AND (name LIKE ? OR owner_name LIKE ? OR email LIKE ? OR city LIKE ?) LIMIT 6', like, like, like, like),
    tickets: all('SELECT t.id, t.code, t.subject, t.status, c.name AS company FROM tickets t LEFT JOIN companies c ON c.id = t.company_id WHERE t.code LIKE ? OR t.subject LIKE ? ORDER BY t.id DESC LIMIT 5', like, like),
  });
}));

export { json };
export default r;
