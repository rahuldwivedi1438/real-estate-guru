// Company → platform support tickets (PRD §6.11). Admin/Director see all company tickets; others see their own.
import { Router } from 'express';
import { h, bad, forbidden, notFound, audit, notifyPlatform, all, get, run, insert, nowIso } from '../lib/common.js';
import { can } from '../lib/rbac.js';

const r = Router();
const CATEGORIES = ['Bug', 'Feature request', 'Billing', 'Account', 'Other'];
const PRIORITIES = ['Critical', 'High', 'Medium', 'Low'];
const seesAll = (u) => ['admin', 'director'].includes(u.base);

r.use((req, _res, next) => (can(req.user, 'tickets', 'view') ? next() : next(forbidden('Your role cannot use support tickets'))));

function scope(req) {
  return seesAll(req.user) ? { sql: 't.company_id = ?', p: [req.user.company_id] } : { sql: 't.company_id = ? AND t.raised_by = ?', p: [req.user.company_id, req.user.id] };
}
function load(req, id) {
  const s = scope(req);
  const t = get(`SELECT t.*, pu.name AS assignee FROM tickets t LEFT JOIN platform_users pu ON pu.id = t.assignee_id WHERE t.id = ? AND ${s.sql}`, id, ...s.p);
  if (!t) throw notFound('Ticket not found');
  return t;
}

r.get('/', h((req, res) => {
  const s = scope(req);
  const where = [s.sql]; const p = [...s.p];
  if (req.query.status) { where.push('t.status = ?'); p.push(req.query.status); }
  if (req.query.q) { where.push('(t.subject LIKE ? OR t.code LIKE ?)'); p.push(`%${req.query.q}%`, `%${req.query.q}%`); }
  const items = all(`SELECT t.*, pu.name AS assignee,
      (SELECT remark FROM ticket_events e WHERE e.ticket_id = t.id ORDER BY e.id DESC LIMIT 1) AS latest_remark,
      (SELECT by_name FROM ticket_events e WHERE e.ticket_id = t.id ORDER BY e.id DESC LIMIT 1) AS latest_by
    FROM tickets t LEFT JOIN platform_users pu ON pu.id = t.assignee_id WHERE ${where.join(' AND ')} ORDER BY t.updated_at DESC`, ...p);
  const counts = Object.fromEntries(all(`SELECT t.status, COUNT(*) n FROM tickets t WHERE ${s.sql} GROUP BY t.status`, ...s.p).map((x) => [x.status, x.n]));
  res.json({ items, counts, total: Object.values(counts).reduce((a, b) => a + b, 0), categories: CATEGORIES, priorities: PRIORITIES, canRaise: can(req.user, 'tickets', 'add') });
}));

r.get('/:id', h((req, res) => {
  const t = load(req, req.params.id);
  res.json({ ticket: t, events: all('SELECT * FROM ticket_events WHERE ticket_id = ? ORDER BY id', t.id) });
}));

r.post('/', h((req, res) => {
  if (!can(req.user, 'tickets', 'add')) throw forbidden('Your role cannot raise tickets');
  const b = req.body || {};
  if (!CATEGORIES.includes(b.category)) throw bad('Pick a category');
  if (!PRIORITIES.includes(b.priority)) throw bad('Pick a priority');
  const subject = String(b.subject || '').trim(); const description = String(b.description || '').trim();
  if (subject.length < 5) throw bad('Write a short subject (at least 5 characters)');
  if (subject.length > 140) throw bad('Keep the subject under 140 characters');
  if (description.length < 10) throw bad('Describe the issue (at least 10 characters)');
  const attachments = Array.isArray(b.attachments) ? b.attachments.slice(0, 5) : b.attachment ? [b.attachment] : [];
  const id = insert('tickets', {
    company_id: req.user.company_id, raised_by: req.user.id, raised_by_name: req.user.name, category: b.category, priority: b.priority,
    subject, description, attachment: attachments.length ? JSON.stringify(attachments) : null, status: 'New',
  });
  const code = `TKT-${1040 + id}`;
  run('UPDATE tickets SET code = ? WHERE id = ?', code, id);
  notifyPlatform({ type: 'new_ticket', title: `New ticket ${code}`, body: `${req.user.company.name} · ${req.user.name} · ${subject}`, link: `/sa/tickets?open=${id}` });
  audit(req, 'create', 'ticket', id, { code, subject });
  res.json({ ok: true, id, code });
}));

r.post('/:id/reply', h((req, res) => {
  const t = load(req, req.params.id);
  const remark = String(req.body?.remark || '').trim();
  if (!remark) throw bad('Write a reply');
  if (t.status === 'Closed') throw bad('This ticket is closed. Raise a new ticket if the issue is back.');
  insert('ticket_events', { ticket_id: t.id, kind: 'reply', remark, by_name: req.user.name, by_side: 'company' });
  run('UPDATE tickets SET updated_at = ? WHERE id = ?', nowIso(), t.id);
  notifyPlatform({ type: 'ticket_reply', title: `Reply on ${t.code}`, body: `${req.user.name}: ${remark.slice(0, 80)}`, link: `/sa/tickets?open=${t.id}` });
  res.json({ ok: true });
}));

export default r;
