// File uploads (proofs, selfies, agreements, brochures, logos). Returns a URL under /uploads.
import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import crypto from 'node:crypto';
import { UPLOAD_DIR } from '../db.js';
import { requireAuth } from '../lib/auth.js';
import { h, bad } from '../lib/common.js';

const ALLOWED = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.pdf', '.csv', '.xlsx', '.xls', '.doc', '.docx', '.mp4'];
const storage = multer.diskStorage({
  destination: UPLOAD_DIR,
  filename: (_req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${path.extname(file.originalname).toLowerCase()}`),
});
const upload = multer({
  storage, limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, ALLOWED.includes(path.extname(file.originalname).toLowerCase())),
});

const r = Router();
r.post('/', requireAuth(), upload.single('file'), h((req, res) => {
  if (!req.file) throw bad('Upload a PNG, JPG, PDF, CSV or Excel file up to 10 MB');
  res.json({ url: `/uploads/${req.file.filename}`, name: req.file.originalname, size: req.file.size });
}));

/** Data-URL upload (camera selfies on mobile web). */
r.post('/dataurl', requireAuth(), h(async (req, res) => {
  const m = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(req.body?.dataUrl || '');
  if (!m) throw bad('Invalid image');
  const fs = await import('node:fs');
  const name = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), Buffer.from(m[2], 'base64'));
  res.json({ url: `/uploads/${name}` });
}));

export { upload };
export default r;
