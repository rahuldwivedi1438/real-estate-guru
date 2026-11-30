// Update lead status (design: ad-status-update, m-status-sheet). Reason always required; proof when the status asks for it.
// "Token received" converts the lead into a client. Also used for bulk status changes (bulkIds).
import { useEffect, useMemo, useState } from 'react';
import { Banner, Button, FileDrop, Modal, Pill, SelectInput, TextArea, TextInput, useToast } from '../../../components/ui';
import { get, post } from '../../../lib/api';
import { inr, todayStr } from '../../../lib/format';
import { statusColor, useMeta } from '../../../lib/meta';
import { inDays } from './shared';

type LeadLite = { id: number; name: string | null; mobile: string; status: string; project_ids: number[] };
type Unit = { id: number; code: string; type: string | null; price: number | null; status: string };

export function StatusModal({ open, onClose, lead, bulkIds, initialStatus, onDone }: {
  open: boolean; onClose: () => void; lead?: LeadLite | null; bulkIds?: number[]; initialStatus?: string; onDone: (r: { clientId?: number | null }) => void;
}) {
  const { meta } = useMeta();
  const toast = useToast();
  const statuses = meta?.settings.leadStatuses || [];
  const bulk = !lead && !!bulkIds?.length;
  const [f, setF] = useState({ status: '', sub_status: '', reason: '', proof: null as string | null, next_followup: '', site_visit_at: '', project_id: '', token_amount: '', token_date: todayStr(), unit_id: '', deal_value: '', mode: 'UPI', reference: '' });
  const [units, setUnits] = useState<Unit[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: any) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    if (!open) return;
    setErr(null);
    const firstProject = lead?.project_ids?.[0] ? String(lead.project_ids[0]) : '';
    setF({ status: initialStatus || '', sub_status: '', reason: '', proof: null, next_followup: '', site_visit_at: inDays(1), project_id: firstProject, token_amount: '', token_date: todayStr(), unit_id: '', deal_value: '', mode: 'UPI', reference: '' });
  }, [open, lead, initialStatus]);

  const def = statuses.find((s) => s.name === f.status);
  const isToken = f.status === 'Token received';
  const isVisit = f.status === 'Site visit scheduled';
  useEffect(() => {
    if (!isToken || !f.project_id) { setUnits([]); return; }
    get(`/projects/${f.project_id}`).then((r) => setUnits(r.units.filter((u: Unit) => ['Available', 'On hold'].includes(u.status)))).catch(() => setUnits([]));
  }, [isToken, f.project_id]);
  const options = useMemo(() => statuses.filter((s) => !bulk || !['Token received', 'Site visit scheduled'].includes(s.name)).map((s) => ({ value: s.name, label: s.name + (lead && s.name === lead.status ? ' (current)' : '') })), [statuses, bulk, lead]);
  const projects = (meta?.projects || []).filter((p) => ['Open for sale', 'Pre-launch'].includes(p.status) || lead?.project_ids.includes(p.id));

  async function save() {
    setErr(null);
    if (!f.status) return setErr('Pick the new status');
    if (!f.reason.trim()) return setErr('Enter the reason for this update');
    if (def?.proofRequired && !f.proof) return setErr(`Upload proof — required for “${f.status}”`);
    if (isVisit && !f.site_visit_at) return setErr('Enter the visit date and time');
    if (isToken && (!Number(f.token_amount) || !f.token_date)) return setErr('Enter token amount and date');
    const body: Record<string, unknown> = { status: f.status, sub_status: f.sub_status || null, reason: f.reason, proof: f.proof, next_followup: def?.closes ? null : f.next_followup || null };
    if (isVisit) Object.assign(body, { site_visit_at: f.site_visit_at, project_id: f.project_id || null });
    if (isToken) Object.assign(body, { token_amount: Number(f.token_amount), token_date: f.token_date, token_proof: f.proof, project_id: f.project_id || null, unit_id: f.unit_id ? Number(f.unit_id) : null, deal_value: f.deal_value ? Number(f.deal_value) : null, mode: f.mode, reference: f.reference });
    setBusy(true);
    try {
      if (bulk) {
        const r = await post('/leads/bulk', { ...body, ids: bulkIds, action: 'status' });
        if (r.failed?.length) toast.error(`${r.done} updated, ${r.failed.length} failed: ${r.failed[0].error}`); else toast.success(`${r.done} lead${r.done === 1 ? '' : 's'} updated`);
        onDone({});
      } else {
        const r = await post(`/leads/${lead!.id}/status`, body);
        toast.success(isToken ? 'Token received — lead converted to client' : 'Status updated');
        onDone({ clientId: r.clientId });
      }
      onClose();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }

  return (
    <Modal open={open} onClose={onClose} title={bulk ? `Change status · ${bulkIds!.length} leads` : isToken ? 'Mark token received' : 'Update lead status'}
      sub={lead ? `${lead.name || 'Lead'} · ${lead.mobile}` : 'Reason is recorded on every selected lead'} size="md"
      footLeft="Logged with your name and time in the status history. It cannot be edited later."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant={isToken ? 'success' : 'primary'} icon={isToken ? 'rupee' : 'statusUpdate'} loading={busy} onClick={save}>{isToken ? 'Convert to client' : 'Update status'}</Button></>}>
      {lead && <div className="row wrap small slate">Current <Pill color={statusColor(lead.status, meta?.settings)}>{lead.status}</Pill>{f.status && f.status !== lead.status && <>→ <Pill color={statusColor(f.status, meta?.settings)}>{f.status}</Pill></>}</div>}
      <div className="form-grid two">
        <SelectInput label="New status" required value={f.status} placeholder="Select status" options={options} onChange={(e) => set('status', e.target.value)} />
        <SelectInput label="Sub-status / reason" value={f.sub_status} placeholder="None" options={meta?.settings.leadSubStatuses || []} onChange={(e) => set('sub_status', e.target.value)} />
        {isVisit && <>
          <TextInput label="Visit date & time" required type="datetime-local" value={f.site_visit_at} onChange={(e) => set('site_visit_at', e.target.value)} />
          <SelectInput label="Visit project" value={f.project_id} placeholder="Select" options={projects.map((p) => ({ value: p.id, label: p.name }))} onChange={(e) => set('project_id', e.target.value)} />
        </>}
        {isToken && <>
          <TextInput label="Token amount (₹)" required type="number" min={1} value={f.token_amount} onChange={(e) => set('token_amount', e.target.value)} hint={f.token_amount ? inr(Number(f.token_amount)) : undefined} />
          <TextInput label="Token date" required type="date" max={todayStr()} value={f.token_date} onChange={(e) => set('token_date', e.target.value)} />
          <SelectInput label="Project" value={f.project_id} placeholder="Select" options={projects.map((p) => ({ value: p.id, label: p.name }))} onChange={(e) => { set('project_id', e.target.value); set('unit_id', ''); }} />
          <SelectInput label="Unit booked" value={f.unit_id} placeholder={f.project_id ? (units.length ? 'Select unit' : 'No available units') : 'Pick a project first'}
            options={units.map((u) => ({ value: u.id, label: `${u.code}${u.type ? ` · ${u.type}` : ''}${u.price ? ` · ${inr(u.price)}` : ''}${u.status === 'On hold' ? ' (on hold)' : ''}` }))}
            onChange={(e) => { set('unit_id', e.target.value); const u = units.find((x) => String(x.id) === e.target.value); if (u?.price && !f.deal_value) set('deal_value', String(u.price)); }} />
          <TextInput label="Deal value (₹)" type="number" min={0} value={f.deal_value} onChange={(e) => set('deal_value', e.target.value)} hint={f.deal_value ? inr(Number(f.deal_value)) : 'Defaults to unit price'} />
          <SelectInput label="Payment mode" value={f.mode} options={['UPI', 'NEFT', 'RTGS', 'Cheque', 'Cash', 'Card']} onChange={(e) => set('mode', e.target.value)} />
          <TextInput label="Reference / UTR" span="all" value={f.reference} onChange={(e) => set('reference', e.target.value)} />
        </>}
        <TextArea label="Reason for update" required span="all" value={f.reason} onChange={(e) => set('reason', e.target.value)} placeholder="What happened on the call or visit?" />
        {!bulk && (
          <div className="spanall">
            <FileDrop label={isToken ? 'Token proof — receipt, cheque or payment screenshot' : 'Proof — call log or WhatsApp screenshot'} required={!!def?.proofRequired}
              hint={def?.proofRequired ? 'Required for this status · PNG, JPG or PDF up to 10 MB' : 'Optional · PNG, JPG or PDF up to 10 MB'} value={f.proof} onUploaded={(u) => set('proof', u)} />
          </div>
        )}
        {bulk && def?.proofRequired && <div className="spanall"><Banner tone="warn">“{f.status}” needs proof, so update these leads one at a time.</Banner></div>}
        {!def?.closes && <TextInput label="Next follow-up" type="datetime-local" span="all" value={f.next_followup} onChange={(e) => set('next_followup', e.target.value)} hint={isVisit ? 'Defaults to the visit time' : undefined} />}
      </div>
      {isToken && <Banner tone="ok">The lead moves to Clients, the unit is marked Booked, and Admin, Director and the reporting chain are notified.</Banner>}
      {err && <Banner tone="danger">{err}</Banner>}
    </Modal>
  );
}
