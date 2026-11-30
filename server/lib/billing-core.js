// Subscription billing maths shared by quote + checkout (PRD §5.4, §6.13).
import { get, all, getSetting, json } from '../db.js';
import { bad, planPricing, today, addMonths, daysBetween, subscriptionState } from './common.js';

/** Rank plans for upgrade/downgrade checks: by lead limit, then price. */
export const planRank = (p) => Number(p.lead_limit) || 0;

export function livePlans() {
  return all("SELECT * FROM plans WHERE status = 'Live' ORDER BY lead_limit").map((p) => {
    const prices = json(p.prices, {});
    const durations = Object.keys(prices).map(Number).sort((a, b) => a - b);
    return {
      id: p.id, name: p.name, type: p.type, tagline: p.tagline, lead_limit: p.lead_limit, employee_limit: p.employee_limit, director_limit: p.director_limit,
      features: json(p.features, {}), discount_pct: p.discount_pct, discount_to: p.discount_to, gst_applicable: !!p.gst_applicable,
      durations, pricing: Object.fromEntries(durations.map((m) => [m, planPricing(p, m)])),
    };
  });
}

/**
 * Build an order: list price, discount, pro-rata credit (upgrade mid-term), coupon, GST, total.
 * kind: 'renew' (same plan) | 'upgrade' (higher plan) | 'new' (no current plan / expired)
 */
export function quote(companyId, planId, months, couponCode) {
  const plan = get('SELECT * FROM plans WHERE id = ?', planId);
  if (!plan || plan.status !== 'Live') throw bad('This plan is not available');
  months = Number(months);
  const pr = planPricing(plan, months);
  if (!json(plan.prices, {})[String(months)] && json(plan.prices, {})[String(months)] !== 0) throw bad('This duration is not offered for the plan');
  const company = get('SELECT * FROM companies WHERE id = ?', companyId);
  const sub = subscriptionState(companyId);
  const current = company.plan_id ? get('SELECT * FROM plans WHERE id = ?', company.plan_id) : null;
  let kind = 'new';
  if (current && current.id === plan.id) kind = 'renew';
  else if (current) {
    if (planRank(plan) < planRank(current)) throw bad(`Downgrading from ${current.name} to ${plan.name} is not allowed. You can renew or upgrade.`);
    kind = 'upgrade';
  }
  // pro-rata credit for remaining value of the current plan when upgrading while active
  let credit = 0; let creditNote = null;
  if (kind === 'upgrade' && sub.state === 'active' && sub.daysLeft > 0 && company.plan_start && company.plan_expiry) {
    const last = get("SELECT * FROM payments WHERE company_id = ? AND plan_id = ? AND status = 'Success' ORDER BY id DESC LIMIT 1", companyId, current.id);
    const total = Math.max(1, daysBetween(company.plan_start, company.plan_expiry));
    const paid = last ? last.amount - last.tax : 0;
    credit = Math.max(0, Math.round((paid * Math.min(sub.daysLeft, total)) / total));
    creditNote = `Unused value of ${current.name}, ${sub.daysLeft} of ${total} days`;
  }
  let couponPct = 0; let coupon = null;
  if (couponCode) {
    const c = (getSetting('coupons', []) || []).find((x) => x.active && x.code.toUpperCase() === String(couponCode).trim().toUpperCase());
    if (!c) throw bad('This coupon code is not valid');
    if (pr.pct > 0) throw bad('Coupons cannot be combined with an ongoing plan discount');
    couponPct = Number(c.pct) || 0; coupon = c.code;
  }
  const couponOff = Math.round((pr.price * couponPct) / 100);
  const subtotal = Math.max(0, pr.price - couponOff - credit);
  const credited = Math.min(credit, pr.price - couponOff);
  const gstPct = plan.gst_applicable ? Number(getSetting('gst_pct', 18)) : 0;
  const tax = Math.round((subtotal * gstPct) / 100);
  // new validity
  let start = today(); let expiry = addMonths(start, months);
  if (kind === 'renew' && sub.state === 'active' && company.plan_expiry) { start = company.plan_start || today(); expiry = addMonths(company.plan_expiry, months); }
  return {
    plan: { id: plan.id, name: plan.name, lead_limit: plan.lead_limit, employee_limit: plan.employee_limit, director_limit: plan.director_limit },
    current: current ? { id: current.id, name: current.name } : null, kind, months,
    list: pr.list, discountPct: pr.pct, discount: pr.discount, discountTo: plan.discount_to, coupon, couponPct, couponOff,
    credit: credited, creditNote, subtotal, gstPct, tax, total: subtotal + tax, start, expiry,
  };
}
