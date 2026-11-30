// Add / edit lead (design: ad-add-lead, m-add-lead). Mobile is the only required field; duplicates are blocked.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Banner, Button, Checkbox, Chip, Field, Modal, SelectInput, TextInput, useToast } from '../../../components/ui';
import { get, post, put } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { inrShort, mobileDigits } from '../../../lib/format';
import { useDebounced } from '../../../lib/hooks';
import { useMeta } from '../../../lib/meta';
import { PRIORITIES, PURPOSES, TIMELINES, toLocalInput, type Lead } from './shared';

const MAPPABLE = ['Open for sale', 'Pre-launch'];
type Dup = { id: number | null; name: string | null; mobile: string; assignee_name?: string | null; canOpen: boolean } | null;

const blank = {
  mobile: '', name: '', whatsapp: '', alt_mobile: '', email: '', city: '', address: '', project_ids: [] as number[], unit_type: '',
  budget_min: '', budget_max: '', location_pref: '', purpose: '', timeline: '', source: '', campaign: '', priority: 'Warm', next_followup: '', assignee_id: '', consent: true,
};

export function LeadFormModal({ open, onClose, lead, onSaved }: { open: boolean; onClose: () => void; lead?: Lead | null; onSaved: (id: number) => void }) {
  const { user, can } = useAuth();
  const { meta } = useMeta();
  const toast = useToast();
  const [f, setF] = useState({ ...blank });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [dup, setDup] = useState<Dup>(null);
  const [waTouched, setWaTouched] = useState(false);
  const isEdit = !!lead;
  const canEditWa = ['admin', 'director', 'manager'].includes(user?.base || '');

  useEffect(() => {
    if (!open) return;
    setErr(null); setDup(null); setWaTouched(false);
    if (lead) {
      setF({
        mobile: lead.mobile || '', name: lead.name || '', whatsapp: lead.whatsapp || '', alt_mobile: lead.alt_mobile || '', email: lead.email || '', city: lead.city || '',
        address: lead.address || '', project_ids: lead.project_ids || [], unit_type: lead.unit_type || '', budget_min: lead.budget_min ? String(lead.budget_min) : '',
        budget_max: lead.budget_max ? String(lead.budget_max) : '', location_pref: lead.location_pref || '', purpose: lead.purpose || '', timeline: lead.timeline || '',
        source: lead.source || '', campaign: lead.campaign || '', priority: lead.priority || 'Warm', next_followup: toLocalInput(lead.next_followup), assignee_id: '', consent: !!lead.consent,
      });
      setWaTouched(true);
    } else setF({ ...blank, assignee_id: user?.base === 'executive' ? String(user.id) : '' });
  }, [open, lead, user]);

  const set = (k: keyof typeof blank, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  const dMobile = useDebounced(f.mobile, 350);
  useEffect(() => {
    if (!open || mobileDigits(dMobile).length !== 10) { setDup(null); return; }
    if (isEdit && mobileDigits(dMobile) === mobileDigits(lead?.mobile)) { setDup(null); return; }
    get('/leads/check-duplicate', { mobile: dMobile, except: lead?.id }).then((r) => setDup(r.duplicate)).catch(() => setDup(null));
  }, [dMobile, open, isEdit, lead]);

  const projects = useMemo(() => (meta?.projects || []).filter((p) => MAPPABLE.includes(p.status) || f.project_ids.includes(p.id)), [meta, f.project_ids]);
  const assignees = useMemo(() => (meta?.employees || []).filter((e) => meta?.assignable.includes(e.id)), [meta]);
  const sub = user?.subscription;
  const nearLimit = !isEdit && sub && sub.limits.leads > 0 && sub.usage.leads / sub.limits.leads >= 0.9;

  async function save() {
    setErr(null);
    if (mobileDigits(f.mobile).length !== 10) { setErr('Enter a valid 10-digit mobile number'); return; }
    if (dup) { setErr('This mobile number already belongs to another lead'); return; }
    const body: Record<string, unknown> = {
      mobile: f.mobile, name: f.name, alt_mobile: f.alt_mobile, email: f.email, city: f.city, address: f.address, project_ids: f.project_ids,
      unit_type: f.unit_type, budget_min: f.budget_min, budget_max: f.budget_max, location_pref: f.location_pref, purpose: f.purpose, timeline: f.timeline,
      source: f.source, campaign: f.campaign, priority: f.priority, next_followup: f.next_followup || null, consent: f.consent,
    };
    if (canEditWa && (waTouched || isEdit)) body.whatsapp = f.whatsapp || f.mobile;
    if (!isEdit && f.assignee_id) body.assignee_id = Number(f.assignee_id);
    setBusy(true);
    try {
      if (isEdit) { await put(`/leads/${lead!.id}`, body); toast.success('Lead updated'); onClose(); onSaved(lead!.id); }
      else { const r = await post('/leads', body); toast.success('Lead added'); onClose(); onSaved(r.id); }
    } catch (e: any) { setErr(e.message); if (e.data?.duplicate) setDup({ ...e.data.duplicate, mobile: f.mobile, canOpen: !!e.data.duplicate.id }); }
    finally { setBusy(false); }
  }

  return (
    <Modal open={open} onClose={onClose} title={isEdit ? `Edit lead · ${lead?.name || lead?.mobile}` : 'Add lead'} size="lg"
      footLeft="Mobile number is the only required field"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="save" loading={busy} onClick={save} disabled={!!dup}>{isEdit ? 'Save changes' : 'Save lead'}</Button></>}>
      {nearLimit && <Banner tone="warn">You have used {Math.round((sub!.usage.leads / sub!.limits.leads) * 100)}% of your {sub!.plan?.name} plan's lead limit. <Link to="/subscription">Upgrade</Link> to keep adding leads.</Banner>}
      <div className="form-grid">
        <div className="form-section">Contact</div>
        <TextInput label="Mobile number" required type="tel" inputMode="tel" placeholder="+91 98765 43210" value={f.mobile} autoFocus={!isEdit}
          onChange={(e) => { set('mobile', e.target.value); if (!waTouched) set('whatsapp', e.target.value); }} hint="Checked for duplicates" error={dup ? 'Duplicate mobile number' : null} />
        <TextInput label="Lead name" placeholder="Full name" value={f.name} onChange={(e) => set('name', e.target.value)} />
        <TextInput label="WhatsApp number" type="tel" value={canEditWa ? f.whatsapp : (f.whatsapp || f.mobile)} disabled={!canEditWa}
          onChange={(e) => { setWaTouched(true); set('whatsapp', e.target.value); }} hint={canEditWa ? 'Defaults to mobile' : 'Same as mobile · editable by Admin, Director or Manager'} />
        {dup && (
          <div className="spanall">
            <Banner tone="danger" action={dup.canOpen && dup.id ? <Button size="sm" to={`/leads/${dup.id}`} onClick={onClose}>Open existing lead</Button> : undefined}>
              {dup.mobile} is already a lead{dup.name ? ` — ${dup.name}` : ''}{dup.assignee_name ? `, assigned to ${dup.assignee_name}` : ''}.{!dup.canOpen && ' It is outside your data scope; ask your manager.'}
            </Banner>
          </div>
        )}
        <TextInput label="Alternate number" type="tel" value={f.alt_mobile} onChange={(e) => set('alt_mobile', e.target.value)} />
        <TextInput label="Email" type="email" value={f.email} onChange={(e) => set('email', e.target.value)} />
        <TextInput label="City" value={f.city} onChange={(e) => set('city', e.target.value)} />
        <TextInput label="Address" span="all" value={f.address} onChange={(e) => set('address', e.target.value)} />

        <div className="form-section">Requirement</div>
        <Field label="Interested projects" span="all" hint="Only Open for sale and Pre-launch projects can be mapped">
          <div className="row wrap">
            {projects.length ? projects.map((p) => (
              <Chip key={p.id} active={f.project_ids.includes(p.id)} onClick={() => set('project_ids', f.project_ids.includes(p.id) ? f.project_ids.filter((x) => x !== p.id) : [...f.project_ids, p.id])}>{p.name}</Chip>
            )) : <span className="muted small">No projects open for sale yet</span>}
          </div>
        </Field>
        <SelectInput label="Unit type" value={f.unit_type} placeholder="Select" options={meta?.settings.unitTypes || []} onChange={(e) => set('unit_type', e.target.value)} />
        <TextInput label="Budget from (₹)" type="number" min={0} value={f.budget_min} onChange={(e) => set('budget_min', e.target.value)} hint={f.budget_min ? inrShort(Number(f.budget_min)) : 'e.g. 6000000'} />
        <TextInput label="Budget to (₹)" type="number" min={0} value={f.budget_max} onChange={(e) => set('budget_max', e.target.value)} hint={f.budget_max ? inrShort(Number(f.budget_max)) : 'e.g. 8000000'} />
        <TextInput label="Preferred location" value={f.location_pref} onChange={(e) => set('location_pref', e.target.value)} />
        <SelectInput label="Purpose" value={f.purpose} placeholder="Select" options={PURPOSES} onChange={(e) => set('purpose', e.target.value)} />
        <SelectInput label="Timeline to buy" value={f.timeline} placeholder="Select" options={TIMELINES} onChange={(e) => set('timeline', e.target.value)} />

        <div className="form-section">Source & pipeline</div>
        <SelectInput label="Lead source" value={f.source} placeholder="Select" options={meta?.settings.sources || []} onChange={(e) => set('source', e.target.value)} />
        <TextInput label="Campaign" value={f.campaign} onChange={(e) => set('campaign', e.target.value)} />
        <Field label="Priority">
          <div className="seg" role="group" aria-label="Priority">
            {PRIORITIES.map((p) => <button key={p} type="button" aria-pressed={f.priority === p} onClick={() => set('priority', p)}>{p}</button>)}
          </div>
        </Field>
        {!isEdit && can('leads', 'assign') && (
          <SelectInput label="Assign to" value={f.assignee_id} placeholder="Unassigned" options={assignees.map((e) => ({ value: e.id, label: `${e.name} · ${e.role}` }))} onChange={(e) => set('assignee_id', e.target.value)} />
        )}
        <TextInput label="Next follow-up" type="datetime-local" value={f.next_followup} onChange={(e) => set('next_followup', e.target.value)} />
        <div className="spanall"><Checkbox label="Lead consented to be contacted (WhatsApp, SMS, email)" checked={f.consent} onChange={(v) => set('consent', v)} /></div>
      </div>
      {err && <Banner tone="danger">{err}</Banner>}
    </Modal>
  );
}
