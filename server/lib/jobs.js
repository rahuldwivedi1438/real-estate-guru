// Background reminder jobs (run on start, then hourly). Idempotent per day via a marker in notifications.
import { all, get } from '../db.js';
import { notify, today, addDays, getSettingPublic } from './jobs-deps.js';
import { adminIds } from './rbac.js';

function already(userType, userId, type, link, day) {
  return !!get(`SELECT id FROM notifications WHERE user_type=? AND user_id=? AND type=? AND link=? AND date(created_at)=?`, userType, userId, type, link, day);
}

export function runReminders() {
  const t = today();
  // 1) Follow-ups due today → assignee
  for (const l of all(`SELECT id, name, mobile, assignee_id, company_id, next_followup FROM leads
       WHERE deleted_at IS NULL AND assignee_id IS NOT NULL AND date(next_followup) = ? AND status NOT IN ('Token received','Lost')`, t)) {
    const link = `/leads/${l.id}`;
    if (!already('company', l.assignee_id, 'followup_due', link, t)) {
      notify('company', l.assignee_id, { companyId: l.company_id, type: 'followup_due', title: 'Follow-up due today', body: `${l.name || l.mobile} · ${String(l.next_followup).slice(11, 16)}`, link });
    }
  }
  // 2) Client instalments due in 7 / 1 / 0 days or overdue → primary assignee
  for (const d of [7, 1, 0, -1]) {
    const day = addDays(t, d);
    for (const i of all(`SELECT i.*, c.name, c.assignee_id, c.company_id FROM instalments i JOIN clients c ON c.id = i.client_id
        WHERE i.due_date = ? AND c.status != 'Cancelled' AND c.deleted_at IS NULL
        AND (SELECT COALESCE(SUM(amount),0) FROM receipts WHERE instalment_id = i.id) < i.amount`, day)) {
      if (!i.assignee_id) continue;
      const link = `/clients/${i.client_id}`;
      const type = d < 0 ? 'payment_overdue' : 'payment_due';
      if (!already('company', i.assignee_id, type, link, t)) {
        notify('company', i.assignee_id, { companyId: i.company_id, type, title: d < 0 ? 'Payment overdue' : d === 0 ? 'Payment due today' : `Payment due in ${d} day${d > 1 ? 's' : ''}`,
          body: `${i.name} · ${i.label} · ₹${Number(i.amount).toLocaleString('en-IN')}`, link });
      }
    }
  }
  // 3) Plan expiry reminders → company Admin/Director (+ platform team)
  const cfg = getSettingPublic('expiry_reminders', { days: [15, 7, 3, 1, 0] });
  for (const d of cfg.days || []) {
    for (const c of all(`SELECT c.id, c.name, c.plan_expiry, p.name AS plan FROM companies c LEFT JOIN plans p ON p.id = c.plan_id
        WHERE c.deleted_at IS NULL AND c.status = 'Active' AND c.plan_expiry = ?`, addDays(t, d))) {
      for (const uid of adminIds(c.id)) {
        if (!already('company', uid, 'plan_expiry', '/subscription', t)) {
          notify('company', uid, { companyId: c.id, type: 'plan_expiry', title: d === 0 ? 'Your plan expires today' : `Your plan expires in ${d} day${d > 1 ? 's' : ''}`,
            body: `${c.plan} plan · renew to avoid interruption`, link: '/subscription' });
        }
      }
    }
  }
}

export function startJobs() {
  try { runReminders(); } catch (e) { console.error('[jobs]', e.message); }
  setInterval(() => { try { runReminders(); } catch (e) { console.error('[jobs]', e.message); } }, 60 * 60 * 1000);
}
