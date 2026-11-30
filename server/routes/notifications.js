// Notifications for both portals: bell count, list, mark read (deep links live in `link`).
import { Router } from 'express';
import { requireAuth } from '../lib/auth.js';
import { h, all, get, run } from '../lib/common.js';

const r = Router();
r.use(requireAuth());

r.get('/', h((req, res) => {
  const { type, id } = req.user;
  const filter = req.query.filter; // all | unread
  const kind = req.query.kind; // optional type filter
  const where = ['user_type = ?', 'user_id = ?']; const p = [type, id];
  if (filter === 'unread') where.push('read = 0');
  if (kind) { where.push('type = ?'); p.push(kind); }
  const items = all(`SELECT * FROM notifications WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT 200`, ...p);
  const unread = get('SELECT COUNT(*) n FROM notifications WHERE user_type = ? AND user_id = ? AND read = 0', type, id).n;
  res.json({ items, unread });
}));

r.get('/count', h((req, res) => {
  res.json({ unread: get('SELECT COUNT(*) n FROM notifications WHERE user_type = ? AND user_id = ? AND read = 0', req.user.type, req.user.id).n });
}));

r.post('/:id/read', h((req, res) => {
  run('UPDATE notifications SET read = 1 WHERE id = ? AND user_type = ? AND user_id = ?', req.params.id, req.user.type, req.user.id);
  res.json({ ok: true });
}));

r.post('/read-all', h((req, res) => {
  run('UPDATE notifications SET read = 1 WHERE user_type = ? AND user_id = ?', req.user.type, req.user.id);
  res.json({ ok: true });
}));

export default r;
