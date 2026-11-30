// Lead → client conversion (PRD §6.5): "Token received" (amount, date, proof) is the single trigger.
import { get, insert, run, update } from '../db.js';
import { audit, notify, bad, nowIso } from './common.js';
import { adminIds, reportingChain } from './rbac.js';

/**
 * Converts a lead into a client. Idempotent: returns the existing client if the lead was already converted.
 * opts: { token_amount (required), token_date (required), token_proof, project_id, unit_id, deal_value, second_assignee_id }
 */
export function convertLeadToClient(req, lead, opts) {
  const existing = get('SELECT id FROM clients WHERE lead_id = ? AND deleted_at IS NULL', lead.id);
  if (existing) return existing.id;
  const amount = Number(opts.token_amount);
  if (!amount || amount <= 0) throw bad('Enter the token amount');
  if (!opts.token_date) throw bad('Enter the token date');
  const projectIds = JSON.parse(lead.project_ids || '[]');
  const projectId = Number(opts.project_id) || projectIds[0] || null;
  let unitLabel = null; let dealValue = Number(opts.deal_value) || 0;
  if (opts.unit_id) {
    const unit = get('SELECT * FROM units WHERE id = ? AND company_id = ?', opts.unit_id, lead.company_id);
    if (!unit) throw bad('Unit not found');
    if (!['Available', 'On hold'].includes(unit.status)) throw bad(`Unit ${unit.code} is already ${unit.status.toLowerCase()} — pick another unit`);
    run("UPDATE units SET status = 'Booked' WHERE id = ?", unit.id);
    unitLabel = `${unit.code} · ${unit.type || ''}`.trim();
    if (!dealValue) dealValue = unit.price || 0;
  }
  const clientId = insert('clients', {
    company_id: lead.company_id, lead_id: lead.id, name: lead.name, mobile: lead.mobile, email: lead.email,
    project_id: projectId, unit_id: opts.unit_id || null, unit_label: unitLabel || lead.unit_type || null, deal_value: dealValue,
    token_amount: amount, token_date: opts.token_date, token_proof: opts.token_proof || null,
    assignee_id: lead.assignee_id, second_assignee_id: opts.second_assignee_id || null, status: 'Payment due',
  });
  // first instalment = token, already received
  const instId = insert('instalments', { company_id: lead.company_id, client_id: clientId, label: 'Token / booking', due_date: opts.token_date, amount, sort: 0 });
  insert('receipts', { company_id: lead.company_id, client_id: clientId, instalment_id: instId, date: opts.token_date, amount, mode: opts.mode || 'Token', reference: opts.reference || null, proof: opts.token_proof || null, created_by: req.user.id });
  update('leads', lead.id, { token_status: 'Token received', updated_at: nowIso(), last_activity: nowIso() });
  insert('lead_activities', { company_id: lead.company_id, lead_id: lead.id, type: 'token', text: `Token ₹${amount.toLocaleString('en-IN')} received — converted to client`, by_user_id: req.user.id, by_name: req.user.name });
  // notify Admin / Director + reporting chain of the assignee
  const who = new Set([...adminIds(lead.company_id), ...(lead.assignee_id ? reportingChain(lead.assignee_id) : [])]);
  who.delete(req.user.id);
  notify('company', [...who], { companyId: lead.company_id, type: 'token_received', title: 'Token received — new client', body: `${lead.name || lead.mobile} · ₹${amount.toLocaleString('en-IN')}`, link: `/clients/${clientId}` });
  audit(req, 'convert_to_client', 'lead', lead.id, { clientId, amount });
  return clientId;
}
