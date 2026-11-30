// My profile (PRD §6.13): personal details, photo, language; mobile/email change via OTP.
import { Router } from 'express';
import crypto from 'node:crypto';
import { h, bad, forbidden, audit, get, run, insert, update, normMobile } from '../lib/common.js';
import { DEV_OTP } from '../lib/auth.js';

const r = Router();
const OTP_TTL = 5 * 60 * 1000;

r.get('/', h((req, res) => {
  const u = get(`SELECT u.*, r.name AS role_name, r.base, m.name AS manager_name FROM users u JOIN roles r ON r.id = u.role_id
    LEFT JOIN users m ON m.id = u.manager_id WHERE u.id = ?`, req.user.id);
  const company = get('SELECT id, name, logo, poc_name, poc_mobile, poc_email, gstin, pan, address FROM companies WHERE id = ?', req.user.company_id);
  const { bank_account, id_proof_no, ...safe } = u;
  res.json({
    user: { ...safe, bank_account: bank_account ? `•••• ${String(bank_account).slice(-4)}` : null, id_proof_no: id_proof_no ? `•••• ${String(id_proof_no).slice(-4)}` : null },
    company, canEditCompany: req.user.base === 'admin', impersonating: !!req.user.impersonator,
  });
}));

r.put('/', h((req, res) => {
  const b = req.body || {};
  const patch = {};
  if (b.name !== undefined) { const n = String(b.name).trim(); if (n.length < 2) throw bad('Enter your full name'); patch.name = n; }
  for (const k of ['address', 'emergency_name', 'emergency_relation', 'photo', 'dob']) if (b[k] !== undefined) patch[k] = b[k] === '' ? null : b[k];
  if (b.emergency_mobile !== undefined) {
    if (b.emergency_mobile && !normMobile(b.emergency_mobile)) throw bad('Enter a valid 10-digit emergency contact number');
    patch.emergency_mobile = b.emergency_mobile ? normMobile(b.emergency_mobile) : null;
  }
  if (b.whatsapp !== undefined) {
    if (b.whatsapp && !normMobile(b.whatsapp)) throw bad('Enter a valid WhatsApp number');
    patch.whatsapp = b.whatsapp ? normMobile(b.whatsapp) : null;
  }
  if (b.language !== undefined) { if (!['en', 'hi'].includes(b.language)) throw bad('Language must be English or Hindi'); patch.language = b.language; }
  if (!Object.keys(patch).length) throw bad('Nothing to save');
  update('users', req.user.id, patch);
  audit(req, 'update', 'profile', req.user.id, Object.keys(patch));
  res.json({ ok: true });
}));

/** Step 1: send an OTP to the NEW mobile/email. */
r.post('/contact/otp', h((req, res) => {
  if (req.user.impersonator) throw forbidden('Login details cannot be changed while viewing as an employee');
  const { field, value } = req.body || {};
  const key = target(req, field, value);
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const portal = `profile:${req.user.id}:${field}`;
  run('UPDATE otps SET used = 1 WHERE portal = ? AND used = 0', portal);
  insert('otps', { portal, identifier: key, code, expires_at: Date.now() + OTP_TTL, created_at: Date.now() });
  console.log(`[OTP] profile ${field} ${key} → ${code}`);
  res.json({ ok: true, sentTo: field === 'mobile' ? normMobile(key) : key, ...(DEV_OTP ? { devOtp: code } : {}) });
}));

/** Step 2: verify and apply. */
r.post('/contact/verify', h((req, res) => {
  if (req.user.impersonator) throw forbidden('Login details cannot be changed while viewing as an employee');
  const { field, value, code } = req.body || {};
  const key = target(req, field, value);
  const portal = `profile:${req.user.id}:${field}`;
  const otp = get('SELECT * FROM otps WHERE portal = ? AND identifier = ? AND used = 0 ORDER BY id DESC LIMIT 1', portal, key);
  if (!otp || otp.expires_at < Date.now()) throw bad('OTP expired. Send a new one.');
  if (otp.attempts >= 5) throw bad('Too many wrong attempts. Send a new OTP.');
  if (String(code || '').trim() !== otp.code) { run('UPDATE otps SET attempts = attempts + 1 WHERE id = ?', otp.id); throw bad('Wrong OTP'); }
  run('UPDATE otps SET used = 1 WHERE id = ?', otp.id);
  const before = get('SELECT mobile, email FROM users WHERE id = ?', req.user.id);
  if (field === 'mobile') update('users', req.user.id, { mobile: normMobile(key) });
  else update('users', req.user.id, { email: key });
  audit(req, 'change_login', 'profile', req.user.id, { field, before: before[field], after: field === 'mobile' ? normMobile(key) : key });
  res.json({ ok: true });
}));

function target(req, field, value) {
  if (field === 'mobile') {
    const m = normMobile(value);
    if (!m) throw bad('Enter a valid 10-digit mobile number');
    const d = m.replace(/\D/g, '').slice(-10);
    const clash = get("SELECT id FROM users WHERE company_id = ? AND id != ? AND deleted_at IS NULL AND replace(replace(mobile,' ',''),'+91','') = ?", req.user.company_id, req.user.id, d);
    if (clash) throw bad('Another employee already uses this mobile number');
    if (d === String(req.user.mobile || '').replace(/\D/g, '').slice(-10)) throw bad('This is already your mobile number');
    return d;
  }
  if (field === 'email') {
    const e = String(value || '').trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(e)) throw bad('Enter a valid email');
    if (get('SELECT id FROM users WHERE lower(email) = ? AND id != ? AND deleted_at IS NULL', e, req.user.id)) throw bad('This email is already used by another account');
    return e;
  }
  throw bad('You can change mobile or email');
}

export default r;
