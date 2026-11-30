// My subscription (PRD §6.13): plan, usage, invoices, autopay, quote, simulated Razorpay checkout, GST invoice.
// Not wrapped in `writable` — renewal must work during the grace period and after expiry.
import { Router } from 'express';
import crypto from 'node:crypto';
import { h, bad, forbidden, notFound, audit, notify, notifyPlatform, subscriptionState, get, all, run, insert, update, json } from '../lib/common.js';
import { getSetting } from '../db.js';
import { adminIds, can } from '../lib/rbac.js';
import { livePlans, quote, planRank } from '../lib/billing-core.js';

const r = Router();
const canManage = (u) => can(u, 'subscription', 'edit') || ['admin', 'director'].includes(u.base);
r.use((req, _res, next) => (can(req.user, 'subscription', 'view') || ['admin', 'director'].includes(req.user.base) ? next() : next(forbidden('Only Admin and Director can manage the subscription'))));

r.get('/', h((req, res) => {
  const cid = req.user.company_id;
  const company = get('SELECT id, name, email, mobile, address, city, gstin, autopay, plan_id FROM companies WHERE id = ?', cid);
  const cur = company.plan_id ? get('SELECT * FROM plans WHERE id = ?', company.plan_id) : null;
  const invoices = all(`SELECT p.id, p.invoice_no, p.months, p.amount, p.tax, p.list_price, p.discount, p.credit, p.method, p.status, p.txn_id, p.created_at, pl.name AS plan
    FROM payments p LEFT JOIN plans pl ON pl.id = p.plan_id WHERE p.company_id = ? ORDER BY p.id DESC`, cid);
  const lastMethod = invoices.find((i) => i.status === 'Success')?.method || null;
  res.json({
    subscription: subscriptionState(cid), company, invoices, lastMethod,
    plans: livePlans().map((p) => ({ ...p, isCurrent: cur?.id === p.id, isLower: cur ? planRank(p) < planRank(cur) : false })),
    gstPct: Number(getSetting('gst_pct', 18)), canManage: canManage(req.user),
  });
}));

r.post('/autopay', h((req, res) => {
  if (!canManage(req.user)) throw forbidden();
  const on = !!req.body?.on;
  update('companies', req.user.company_id, { autopay: on ? 1 : 0 });
  audit(req, on ? 'autopay_on' : 'autopay_off', 'subscription', req.user.company_id);
  res.json({ ok: true, autopay: on });
}));

r.post('/quote', h((req, res) => {
  const { plan_id, months, coupon } = req.body || {};
  res.json(quote(req.user.company_id, plan_id, months, coupon));
}));

const METHODS = ['UPI', 'Card', 'Net banking', 'Wallet'];
function validatePayment(method, d = {}) {
  if (!METHODS.includes(method)) throw bad('Pick a payment method');
  if (method === 'UPI' && !/^[\w.-]{2,}@[a-z]{2,}$/i.test(String(d.upi || '').trim())) throw bad('Enter a valid UPI ID, like name@okhdfcbank');
  if (method === 'Card') {
    const n = String(d.cardNumber || '').replace(/\s/g, '');
    if (!/^\d{16}$/.test(n)) throw bad('Enter the 16-digit card number');
    // Luhn
    let sum = 0; for (let i = 0; i < 16; i++) { let x = Number(n[15 - i]); if (i % 2) { x *= 2; if (x > 9) x -= 9; } sum += x; }
    if (sum % 10) throw bad('This card number is not valid');
    const m = /^(\d{2})\/(\d{2})$/.exec(String(d.expiry || ''));
    if (!m || Number(m[1]) < 1 || Number(m[1]) > 12) throw bad('Enter expiry as MM/YY');
    const exp = new Date(2000 + Number(m[2]), Number(m[1]), 0);
    if (exp < new Date()) throw bad('This card has expired');
    if (!/^\d{3,4}$/.test(String(d.cvv || ''))) throw bad('Enter the CVV');
    if (!String(d.cardName || '').trim()) throw bad('Enter the name on the card');
  }
  if (method === 'Net banking' && !String(d.bank || '').trim()) throw bad('Pick your bank');
  if (method === 'Wallet' && !String(d.wallet || '').trim()) throw bad('Pick a wallet');
}

function nextInvoiceNo() {
  const prefix = getSetting('invoice_prefix', 'REG/26-27/');
  const last = get("SELECT invoice_no FROM payments WHERE invoice_no LIKE ? ORDER BY id DESC LIMIT 1", `${prefix}%`);
  const n = last ? Number(String(last.invoice_no).slice(prefix.length)) || 0 : 0;
  return `${prefix}${String(n + 1).padStart(4, '0')}`;
}

r.post('/checkout', h((req, res) => {
  if (!canManage(req.user)) throw forbidden('Only Admin and Director can buy a plan');
  if (req.user.impersonator) throw forbidden('Exit the employee view to make a payment');
  const b = req.body || {};
  const q = quote(req.user.company_id, b.plan_id, b.months, b.coupon);
  const cid = req.user.company_id;
  const company = get('SELECT * FROM companies WHERE id = ?', cid);
  if (q.total > 0) validatePayment(b.method, b.payment);
  if (b.billing) {
    const bl = b.billing;
    if (!String(bl.name || '').trim()) throw bad('Enter the company name for the invoice');
    if (!/^\S+@\S+\.\S+$/.test(String(bl.email || ''))) throw bad('Enter a billing email');
    if (bl.gstin && !/^[0-9]{2}[A-Z0-9]{13}$/i.test(String(bl.gstin).trim())) throw bad('GSTIN should be 15 characters, like 27AABCS1234F1Z5');
  }
  const txn = `pay_${crypto.randomBytes(7).toString('hex')}`;
  const method = q.total > 0 ? (b.autopay && ['UPI', 'Card'].includes(b.method) ? `${b.method === 'UPI' ? 'UPI AutoPay' : 'Card mandate'}` : b.method) : 'Free';

  if (b.simulateFail) {
    const pid = insert('payments', { company_id: cid, plan_id: q.plan.id, months: q.months, list_price: q.list, discount: q.discount + q.couponOff, credit: q.credit, tax: q.tax, amount: q.total, method, txn_id: txn, status: 'Failed' });
    notifyPlatform({ type: 'payment_failed', title: 'Payment failed', body: `${company.name} · ${q.plan.name} · ${method}`, link: '/sa/payments' });
    audit(req, 'payment_failed', 'payment', pid, { plan: q.plan.name, total: q.total });
    return res.status(402).json({ error: 'Payment was declined by the bank (test mode). No money was taken — try again or use another method.', paymentId: pid });
  }

  const invoiceNo = nextInvoiceNo();
  const pid = insert('payments', {
    company_id: cid, plan_id: q.plan.id, months: q.months, list_price: q.list, discount: q.discount + q.couponOff, credit: q.credit,
    tax: q.tax, amount: q.total, method, txn_id: txn, status: 'Success', invoice_no: invoiceNo,
  });
  const billing = b.billing ? { billingName: b.billing.name, billingEmail: b.billing.email, billingGstin: b.billing.gstin || null, billingAddress: b.billing.address || null } : {};
  update('companies', cid, {
    plan_id: q.plan.id, plan_months: q.months, plan_start: q.start, plan_expiry: q.expiry, autopay: b.autopay ? 1 : 0,
    ...(billing.billingGstin && !company.gstin ? { gstin: billing.billingGstin.toUpperCase() } : {}),
  });
  if (q.kind !== 'renew') run('INSERT INTO plan_changes(company_id, from_plan_id, to_plan_id, old_expiry, new_expiry, reason, by_name) VALUES(?,?,?,?,?,?,?)',
    cid, company.plan_id, q.plan.id, company.plan_expiry, q.expiry, q.kind === 'upgrade' ? 'Self-serve upgrade' : 'Self-serve purchase', req.user.name);
  const isRenewal = q.kind === 'renew';
  notifyPlatform({ type: isRenewal ? 'renewal' : 'new_subscription', title: isRenewal ? 'Plan renewed' : q.kind === 'upgrade' ? 'Plan upgraded' : 'New subscription',
    body: `${company.name} · ${q.plan.name} · ${q.months} months · ₹${q.total.toLocaleString('en-IN')}`, link: `/sa/customers/${cid}` });
  notify('company', adminIds(cid), { companyId: cid, type: 'plan_expiry', title: `${q.plan.name} plan active till ${q.expiry}`, body: `Payment of ₹${q.total.toLocaleString('en-IN')} received · invoice ${invoiceNo}`, link: '/subscription' });
  audit(req, 'subscription_purchase', 'payment', pid, { plan: q.plan.name, months: q.months, kind: q.kind, total: q.total, ...billing });
  res.json({ ok: true, paymentId: pid, invoiceNo, txn, expiry: q.expiry, total: q.total, plan: q.plan.name, kind: q.kind });
}));

// ---------- GST tax invoice (printable HTML) ----------
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rupee = (n) => `₹ ${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
r.get('/invoices/:id', h((req, res) => {
  const p = get(`SELECT p.*, pl.name AS plan FROM payments p LEFT JOIN plans pl ON pl.id = p.plan_id WHERE p.id = ? AND p.company_id = ?`, req.params.id, req.user.company_id);
  if (!p) throw notFound('Invoice not found');
  if (p.status !== 'Success' || !p.invoice_no) throw bad('Invoices are issued only for successful payments');
  const c = get('SELECT * FROM companies WHERE id = ?', req.user.company_id);
  const intra = String(c.gstin || '27').slice(0, 2) === '29'; // seller (Real eState Guru) registered in Karnataka (29)
  const taxable = p.amount - p.tax;
  const half = Math.round(p.tax / 2);
  const d = new Date(p.created_at.replace(' ', 'T'));
  const date = `${String(d.getDate()).padStart(2, '0')}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]}-${d.getFullYear()}`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Tax invoice ${esc(p.invoice_no)}</title>
<style>body{font-family:Inter,system-ui,sans-serif;color:#0F0D2E;margin:0;padding:40px;font-size:13px}h1{font-size:22px;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:16px}
th,td{padding:8px 10px;border-bottom:1px solid #ECEAF8;text-align:left}th{background:#FAF9FF;font-size:11px;text-transform:uppercase;letter-spacing:.4px;color:#4B5065}.r{text-align:right}
.head{display:flex;justify-content:space-between;gap:24px;border-bottom:3px solid #6A3BF0;padding-bottom:16px}.muted{color:#6B7086}.grid{display:flex;gap:40px;margin-top:20px}
.tot td{font-weight:700;font-size:15px}.btn{background:#6A3BF0;color:#fff;border:none;border-radius:8px;padding:10px 16px;font-weight:600;cursor:pointer}@media print{.noprint{display:none}body{padding:0}}</style></head>
<body><div class="noprint" style="text-align:right;margin-bottom:16px"><button class="btn" onclick="window.print()">Download PDF / Print</button></div>
<div class="head"><div><div style="font-weight:800;font-size:20px">Real eState <span style="color:#6A3BF0">Guru</span></div>
<div class="muted">Real eState Guru Technologies Pvt Ltd<br>Koramangala, Bengaluru, Karnataka 560034<br>GSTIN 29AAKCR4521M1Z3 · PAN AAKCR4521M</div></div>
<div style="text-align:right"><h1>TAX INVOICE</h1><div>Invoice no. <b>${esc(p.invoice_no)}</b></div><div>Date ${date}</div><div class="muted">Payment ${esc(p.txn_id)} · ${esc(p.method)}</div></div></div>
<div class="grid"><div><div class="muted">Billed to</div><b>${esc(c.name)}</b><br>${esc(c.address || '')}${c.city ? `, ${esc(c.city)}` : ''}<br>${c.gstin ? `GSTIN ${esc(c.gstin)}` : 'GSTIN: not registered'}<br>${esc(c.email || '')}</div>
<div><div class="muted">Place of supply</div>${esc(c.city || '—')}<br><span class="muted">Reverse charge: No</span></div></div>
<table><thead><tr><th>Description</th><th>HSN/SAC</th><th class="r">Amount</th></tr></thead><tbody>
<tr><td>${esc(p.plan)} plan subscription · ${p.months} months (SaaS)</td><td>998314</td><td class="r">${rupee(p.list_price)}</td></tr>
${p.discount ? `<tr><td>Discount</td><td></td><td class="r">− ${rupee(p.discount)}</td></tr>` : ''}
${p.credit ? `<tr><td>Pro-rata credit from previous plan</td><td></td><td class="r">− ${rupee(p.credit)}</td></tr>` : ''}
<tr><td><b>Taxable value</b></td><td></td><td class="r"><b>${rupee(taxable)}</b></td></tr>
${intra ? `<tr><td>CGST @ 9%</td><td></td><td class="r">${rupee(half)}</td></tr><tr><td>SGST @ 9%</td><td></td><td class="r">${rupee(p.tax - half)}</td></tr>`
    : `<tr><td>IGST @ 18%</td><td></td><td class="r">${rupee(p.tax)}</td></tr>`}
<tr class="tot"><td>Total paid</td><td></td><td class="r">${rupee(p.amount)}</td></tr></tbody></table>
<p class="muted" style="margin-top:24px">This is a computer-generated invoice and needs no signature. Prices exclude 18% GST, which is added at checkout.</p></body></html>`;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
}));

void json; void run;
export default r;
