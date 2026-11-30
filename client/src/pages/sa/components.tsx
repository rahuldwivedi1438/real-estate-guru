// Super Admin shared pieces: customer form, plan form, change-plan, theme, invoice and ticket-status dialogs.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Banner, Button, Checkbox, Modal, Pill, SelectInput, TextArea, TextInput, useToast } from '../../components/ui';
import { Icon } from '../../components/Icon';
import { get, post, put } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { date, dateTime, inr } from '../../lib/format';
import { statusColor } from '../../lib/meta';
import './sa.css';

export const durationLabel = (m: number) => (m === 12 ? '1 year' : m === 24 ? '2 years' : m === 1 ? '1 month' : `${m} months`);
export const DURATIONS = [3, 6, 12, 24, 1, 2];

export const THEMES = [
  { key: 'indigo', name: 'Guru Indigo', primary: '#6A3BF0', night: '#1A1452', hero: 'linear-gradient(135deg,#2448F0,#4F6BF3 45%,#A9B6F5)' },
  { key: 'ocean', name: 'Ocean Blue', primary: '#0E7490', night: '#0B2A3C', hero: 'linear-gradient(135deg,#0B5E75,#0E7490 45%,#9ADBEA)' },
  { key: 'emerald', name: 'Emerald', primary: '#047857', night: '#0B2B22', hero: 'linear-gradient(135deg,#065F46,#059669 45%,#A7E3CC)' },
  { key: 'sunset', name: 'Sunset', primary: '#C2410C', night: '#3A1408', hero: 'linear-gradient(135deg,#9A3412,#EA580C 45%,#FDBA8C)' },
  { key: 'maroon', name: 'Royal Maroon', primary: '#9F1239', night: '#2E0A16', hero: 'linear-gradient(135deg,#881337,#BE123C 45%,#F5A8BC)' },
  { key: 'graphite', name: 'Graphite', primary: '#334155', night: '#111827', hero: 'linear-gradient(135deg,#1E293B,#475569 45%,#CBD5E1)' },
];
export const themeName = (k?: string) => THEMES.find((t) => t.key === k)?.name || 'Guru Indigo';

/** Platform-role permission check on the client (server enforces too). */
export function useSaCan() {
  const { user } = useAuth();
  return (module: string, action = 'view') => !!user && (user.role === 'Super Admin' || (user.platformPerms?.[module] || []).includes(action));
}

export const fieldErrors = (e: any): Record<string, string> => (e?.data?.fields as Record<string, string>) || {};

export function ThemeSwatch({ t, active, onClick }: { t: (typeof THEMES)[number]; active?: boolean; onClick?: () => void }) {
  return (
    <button type="button" className={`sa-swatch ${active ? 'on' : ''}`} onClick={onClick} aria-pressed={!!active}>
      <span className="sa-swatch-chip" style={{ background: t.hero }}><span style={{ background: t.night }} /><span style={{ background: t.primary }} /></span>
      <span className="sa-swatch-name">{t.name}{t.key === 'indigo' && <span className="muted small"> · Default</span>}</span>
    </button>
  );
}

/* ---------------- Customer form (add / edit) ---------------- */
type Customer = Record<string, any>;
const EMPTY = { name: '', owner_name: '', email: '', mobile: '', website: '', address: '', city: '', map_url: '', gstin: '', pan: '', id_proof: '', rera: '', poc_name: '', poc_mobile: '', poc_email: '', logo: '', theme: 'indigo' };
export function CustomerFormModal({ open, onClose, initial, onSaved }: { open: boolean; onClose: () => void; initial?: Customer | null; onSaved: (id: number) => void }) {
  const toast = useToast();
  const [f, setF] = useState<Record<string, string>>(EMPTY);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setF(initial ? Object.fromEntries(Object.keys(EMPTY).map((k) => [k, initial[k] ?? ''])) : EMPTY); setErrs({}); } }, [open, initial]);
  const set = (k: string) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function save() {
    const local: Record<string, string> = {};
    if (!f.name.trim()) local.name = 'Enter the company name';
    if (!f.owner_name.trim()) local.owner_name = 'Enter the owner / director name';
    if (!/^\S+@\S+\.\S+$/.test(f.email)) local.email = 'Enter a valid email';
    if (f.mobile.replace(/\D/g, '').length < 10) local.mobile = 'Enter a 10-digit mobile number';
    if (!f.address.trim()) local.address = 'Enter the registered address';
    setErrs(local); if (Object.keys(local).length) return;
    setBusy(true);
    try {
      if (initial?.id) { await put(`/sa/customers/${initial.id}`, f); toast.success('Customer updated'); onSaved(initial.id); }
      else { const r = await post('/sa/customers', f); toast.success(r.message || 'Customer created'); onSaved(r.id); }
      onClose();
    } catch (e: any) { setErrs(fieldErrors(e)); toast.error(e.message); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} size="lg" title={initial?.id ? 'Edit customer' : 'Add customer'} sub={initial?.id ? initial.name : 'Creates the company and its Admin login'}
      footLeft={initial?.id ? undefined : 'Assigned the Free plan · welcome email + SMS sent'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="check" loading={busy} onClick={save}>{initial?.id ? 'Save changes' : 'Create customer'}</Button></>}>
      <div className="form-grid">
        <div className="form-section">Company</div>
        <TextInput label="Company name" required value={f.name} onChange={set('name')} placeholder="e.g. Sunrise Realty" error={errs.name} />
        <TextInput label="Owner / Director name" required value={f.owner_name} onChange={set('owner_name')} placeholder="Full name" error={errs.owner_name} />
        <TextInput label="Email" type="email" required value={f.email} onChange={set('email')} placeholder="owner@company.com" error={errs.email} />
        <TextInput label="Mobile number" type="tel" required value={f.mobile} onChange={set('mobile')} placeholder="+91" error={errs.mobile} hint={initial?.id ? 'Company contact number' : 'Becomes the Admin login'} />
        <TextInput label="Company website" value={f.website} onChange={set('website')} placeholder="https://" />
        <TextInput label="City" value={f.city} onChange={set('city')} placeholder="Mumbai" />
        <TextInput label="Registered address" required span={2} value={f.address} onChange={set('address')} placeholder="Building, street, city, PIN" error={errs.address} />
        <TextInput label="Google Maps location" value={f.map_url} onChange={set('map_url')} placeholder="Paste map link" />
        <div className="form-section">Verification</div>
        <TextInput label="GSTIN" value={f.gstin} onChange={set('gstin')} placeholder="15-character GSTIN" error={errs.gstin} hint="Optional" />
        <TextInput label="Company PAN" value={f.pan} onChange={set('pan')} placeholder="ABCDE1234F" error={errs.pan} />
        <TextInput label="Owner ID proof" value={f.id_proof} onChange={set('id_proof')} placeholder="Aadhaar (last 4) / passport" hint="Store only masked numbers" />
        <TextInput label="RERA agent registration no." value={f.rera} onChange={set('rera')} placeholder="Optional" />
        <div className="form-section">Point of contact</div>
        <TextInput label="POC name" value={f.poc_name} onChange={set('poc_name')} />
        <TextInput label="POC mobile" value={f.poc_mobile} onChange={set('poc_mobile')} error={errs.poc_mobile} />
        <TextInput label="POC email" value={f.poc_email} onChange={set('poc_email')} error={errs.poc_email} />
      </div>
    </Modal>
  );
}

/* ---------------- Change plan / extend validity ---------------- */
export function ChangePlanModal({ open, onClose, customer, mode, onSaved }: { open: boolean; onClose: () => void; customer: Customer; mode: 'change' | 'extend'; onSaved: () => void }) {
  const toast = useToast();
  const [plans, setPlans] = useState<any[]>([]);
  const [planId, setPlanId] = useState(''); const [months, setMonths] = useState('12'); const [custom, setCustom] = useState(false);
  const [expiry, setExpiry] = useState(''); const [days, setDays] = useState('15'); const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setErr(null); setReason(''); setExpiry(''); setDays('15'); setCustom(false);
    setPlanId(String(customer.plan_id || '')); setMonths(String(customer.plan_months || 12));
    if (mode === 'change') get('/sa/plans').then(setPlans).catch(() => {});
  }, [open, customer, mode]);
  const plan = plans.find((p) => String(p.id) === planId);
  const durations = plan ? Object.keys(plan.prices).map(Number).sort((a, b) => a - b) : [];
  async function save() {
    if (!reason.trim()) { setErr('A reason is required — it is saved in the customer log'); return; }
    setBusy(true); setErr(null);
    try {
      const body = mode === 'extend'
        ? { mode, reason, ...(expiry ? { expiry } : { extend_days: Number(days) }) }
        : { mode: custom ? 'custom' : 'change', plan_id: Number(planId), months: Number(months), reason, ...(custom && expiry ? { expiry } : {}) };
      const r = await post(`/sa/customers/${customer.id}/plan`, body);
      toast.success(`Saved — valid till ${date(r.expiry)}`); onSaved(); onClose();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title={mode === 'extend' ? 'Extend validity' : 'Change plan'} sub={`${customer.name} · current expiry ${date(customer.plan_expiry)}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={save}>{mode === 'extend' ? 'Extend validity' : 'Change plan'}</Button></>}>
      {mode === 'change' ? (
        <div className="form-grid two">
          <SelectInput label="Plan" required value={planId} onChange={(e) => { setPlanId(e.target.value); const p = plans.find((x) => String(x.id) === e.target.value); if (p) setMonths(Object.keys(p.prices)[0]); }}
            options={plans.filter((p) => p.status !== 'Stopped' || String(p.id) === planId).map((p) => ({ value: p.id, label: `${p.name}${p.status !== 'Live' ? ` (${p.status})` : ''}` }))} placeholder="Pick a plan" />
          <SelectInput label="Duration" value={months} onChange={(e) => setMonths(e.target.value)} options={(durations.length ? durations : [12]).map((m) => ({ value: m, label: `${durationLabel(m)}${plan ? ` · ${inr(plan.pricing.find((x: any) => x.months === m)?.price)}` : ''}` }))} />
          <div className="spanall"><Checkbox label="Grant as a custom arrangement (set my own expiry date, no payment recorded)" checked={custom} onChange={setCustom} /></div>
          {custom && <TextInput label="Custom expiry date" type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} />}
        </div>
      ) : (
        <div className="form-grid two">
          <TextInput label="Extend by (days)" type="number" min={1} value={days} onChange={(e) => { setDays(e.target.value); setExpiry(''); }} />
          <TextInput label="…or set a new expiry date" type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
        </div>
      )}
      <TextArea label="Reason" required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Annual deal signed offline, goodwill for downtime" error={err} />
      <Banner tone="info">The change is logged with your name and the customer's Admin and Directors are notified.</Banner>
    </Modal>
  );
}

/* ---------------- Theme ---------------- */
export function ThemeModal({ open, onClose, customer, onSaved }: { open: boolean; onClose: () => void; customer: Customer; onSaved: () => void }) {
  const toast = useToast();
  const [useDefault, setUseDefault] = useState(true); const [theme, setTheme] = useState('indigo'); const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setTheme(customer.theme || 'indigo'); setUseDefault(!customer.theme || customer.theme === 'indigo'); } }, [open, customer]);
  const t = THEMES.find((x) => x.key === (useDefault ? 'indigo' : theme)) || THEMES[0];
  async function save() {
    setBusy(true);
    try { await post(`/sa/customers/${customer.id}/theme`, { theme: useDefault ? 'indigo' : theme }); toast.success('Theme applied'); onSaved(); onClose(); }
    catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} size="lg" title={`Theme for ${customer.name}`} sub="Choose a colour pattern for this customer"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="theme" loading={busy} onClick={save}>Apply theme</Button></>}>
      <div className="col gap12">
        <label className="check"><input type="radio" checked={useDefault} onChange={() => setUseDefault(true)} />Use platform default (Guru Indigo)</label>
        <label className="check"><input type="radio" checked={!useDefault} onChange={() => setUseDefault(false)} />Use a specific theme for this customer</label>
      </div>
      <div className="sa-swatches" style={{ opacity: useDefault ? 0.5 : 1, pointerEvents: useDefault ? 'none' : undefined }}>
        {THEMES.map((x) => <ThemeSwatch key={x.key} t={x} active={!useDefault && theme === x.key} onClick={() => setTheme(x.key)} />)}
      </div>
      <div className="sa-preview">
        <div className="sa-preview-side" style={{ background: t.night }}>
          <span className="sa-preview-logo" style={{ background: t.hero }} />
          {[0, 1, 2, 3].map((i) => <span key={i} className="sa-preview-nav" style={i === 0 ? { background: 'rgba(255,255,255,.14)' } : undefined} />)}
        </div>
        <div className="sa-preview-main">
          <div className="small muted">Preview · {t.name}</div>
          <b>{customer.name}</b>
          <div className="row"><span className="sa-preview-btn" style={{ background: t.primary }}>Add lead</span><span className="sa-preview-card" style={{ background: t.hero }} /></div>
        </div>
      </div>
      <Banner tone="gray">Applies to {customer.name}'s web and mobile apps, login page, emails and PDF statements. All other customers keep the default.</Banner>
    </Modal>
  );
}

/* ---------------- Plan form ---------------- */
type PlanForm = { id?: number; name: string; type: string; tagline: string; lead_limit: string; employee_limit: string; director_limit: string; status: string; prices: Record<string, string>; enabled: Record<string, boolean>; discount_pct: string; discount_from: string; discount_to: string; gst_applicable: boolean; features: Record<string, boolean> };
const FEATURES = [['finance', 'Client finance module'], ['scheduledExports', 'Scheduled data backups'], ['import', 'Lead import'], ['exports', 'Lead / data export'], ['whatsapp', 'WhatsApp integration'], ['prioritySupport', 'Priority support']];
export function PlanFormModal({ open, onClose, initial, onSaved }: { open: boolean; onClose: () => void; initial?: any | null; onSaved: () => void }) {
  const toast = useToast();
  const blank: PlanForm = { name: '', type: 'Custom', tagline: '', lead_limit: '', employee_limit: '', director_limit: '', status: 'Draft', prices: {}, enabled: { 12: true }, discount_pct: '0', discount_from: '', discount_to: '', gst_applicable: true, features: { import: true } };
  const [f, setF] = useState<PlanForm>(blank); const [errs, setErrs] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return; setErrs({});
    if (initial) setF({
      id: initial.id, name: initial.name, type: initial.type, tagline: initial.tagline || '', lead_limit: String(initial.lead_limit), employee_limit: String(initial.employee_limit), director_limit: String(initial.director_limit),
      status: initial.status, prices: Object.fromEntries(Object.entries(initial.prices).map(([k, v]) => [k, String(v)])), enabled: Object.fromEntries(Object.keys(initial.prices).map((k) => [k, true])),
      discount_pct: String(initial.discount_pct || 0), discount_from: initial.discount_from || '', discount_to: initial.discount_to || '', gst_applicable: !!initial.gst_applicable, features: initial.features || {},
    }); else setF(blank);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initial]);
  const disc = Math.min(100, Math.max(0, Number(f.discount_pct) || 0));
  const after = (v: string) => (v === '' ? null : Math.round(Number(v) * (1 - disc / 100)));
  const previewM = useMemo(() => [12, 6, 3, 24, 2, 1].find((m) => f.enabled[m] && f.prices[m] !== undefined && f.prices[m] !== '') ?? null, [f]);
  async function save() {
    const prices: Record<string, number> = {};
    for (const m of DURATIONS) if (f.enabled[m] && f.prices[m] !== undefined && f.prices[m] !== '') prices[m] = Number(f.prices[m]);
    const body = { ...f, prices, discount_pct: disc, lead_limit: Number(f.lead_limit), employee_limit: Number(f.employee_limit), director_limit: Number(f.director_limit) };
    setBusy(true);
    try {
      if (f.id) await put(`/sa/plans/${f.id}`, body); else await post('/sa/plans', body);
      toast.success(f.id ? 'Plan updated' : 'Plan created'); onSaved(); onClose();
    } catch (e: any) { setErrs(fieldErrors(e)); toast.error(e.message); } finally { setBusy(false); }
  }
  const set = (k: keyof PlanForm) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Modal open={open} onClose={onClose} size="xl" title={f.id ? `Edit plan · ${initial?.name}` : 'Create subscription plan'} sub="Discounted price = list price × (1 − discount %)"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="check" loading={busy} onClick={save}>{f.status === 'Live' ? 'Save & publish' : 'Save plan'}</Button></>}>
      <div className="sa-plan-form">
        <div className="col gap16">
          <div className="form-grid">
            <TextInput label="Plan name" required value={f.name} onChange={set('name')} error={errs.name} placeholder="e.g. Gold" />
            <SelectInput label="Plan type" required value={f.type} onChange={set('type')} options={['Free', 'Basic', 'Gold', 'Premium', 'Custom']} />
            <SelectInput label="Status" value={f.status} onChange={set('status')} options={['Draft', 'Live', 'On hold', 'Stopped']} hint="Only Live plans are visible to customers" />
            <TextInput label="Leads allowed" required type="number" min={1} value={f.lead_limit} onChange={set('lead_limit')} error={errs.lead_limit} />
            <TextInput label="Employees allowed" required type="number" min={1} value={f.employee_limit} onChange={set('employee_limit')} error={errs.employee_limit} />
            <TextInput label="Directors allowed" required type="number" min={1} value={f.director_limit} onChange={set('director_limit')} error={errs.director_limit} />
            <TextInput label="Tagline" span={3} value={f.tagline} onChange={set('tagline')} placeholder="e.g. Most popular" />
          </div>
          <div>
            <div className="field" style={{ marginBottom: 8 }}>Durations and prices {errs.prices && <span className="err">{errs.prices}</span>}</div>
            <div className="table-wrap"><table className="tbl">
              <thead><tr><th>Duration</th><th>Price (₹, excl. GST)</th><th>After discount</th></tr></thead>
              <tbody>{DURATIONS.map((m) => (
                <tr key={m}>
                  <td><Checkbox label={durationLabel(m)} checked={!!f.enabled[m]} onChange={(v) => setF((x) => ({ ...x, enabled: { ...x.enabled, [m]: v } }))} /></td>
                  <td><input className="input" style={{ maxWidth: 180 }} type="number" min={0} disabled={!f.enabled[m]} value={f.prices[m] ?? ''} placeholder="—" aria-label={`Price for ${durationLabel(m)}`}
                    onChange={(e) => setF((x) => ({ ...x, prices: { ...x.prices, [m]: e.target.value } }))} /></td>
                  <td className="num strong">{f.enabled[m] && after(f.prices[m] ?? '') !== null ? inr(after(f.prices[m])) : '—'}</td>
                </tr>
              ))}</tbody>
            </table></div>
          </div>
          <div className="form-grid">
            <TextInput label="Discount %" type="number" min={0} max={100} value={f.discount_pct} onChange={set('discount_pct')} hint="0 to 100" error={errs.discount_pct} />
            <TextInput label="Valid from" type="date" value={f.discount_from} onChange={set('discount_from')} />
            <TextInput label="Valid till" type="date" value={f.discount_to} onChange={set('discount_to')} error={errs.discount_to} />
          </div>
          <div className="col gap12">
            <div className="field">Features</div>
            <div className="grid g2" style={{ gap: 10 }}>
              {FEATURES.map(([k, l]) => <Checkbox key={k} label={l} checked={!!f.features[k]} onChange={(v) => setF((x) => ({ ...x, features: { ...x.features, [k]: v } }))} />)}
              <Checkbox label="GST (18%) applicable" checked={f.gst_applicable} onChange={(v) => setF((x) => ({ ...x, gst_applicable: v }))} />
            </div>
          </div>
        </div>
        <aside className="sa-plan-preview">
          <div className="small muted">Customer preview{previewM ? ` · ${durationLabel(previewM)}` : ''}</div>
          <div className="price-card popular" style={{ marginTop: 12 }}>
            <div className="row between"><b style={{ fontFamily: 'var(--font-display)', fontSize: 18 }}>{f.name || 'Plan name'}</b>{disc > 0 && <span className="discount-badge">{disc}% OFF</span>}</div>
            {f.tagline && <div className="small slate">{f.tagline}</div>}
            {previewM !== null ? <div>
              {disc > 0 && <div className="strike">{inr(Number(f.prices[previewM]))}</div>}
              <div className="big">{Number(f.prices[previewM]) === 0 ? 'Free' : inr(after(f.prices[previewM]))}</div>
              <div className="small muted">{durationLabel(previewM)}{f.gst_applicable ? ' · + GST' : ''}</div>
            </div> : <div className="muted small">Add a price to preview</div>}
            <ul>
              <li><Icon name="check" size={14} />{Number(f.lead_limit || 0).toLocaleString('en-IN')} leads</li>
              <li><Icon name="check" size={14} />{f.employee_limit || 0} employees</li>
              <li><Icon name="check" size={14} />{f.director_limit || 0} directors</li>
              {FEATURES.filter(([k]) => f.features[k]).map(([k, l]) => <li key={k}><Icon name="check" size={14} />{l}</li>)}
            </ul>
          </div>
        </aside>
      </div>
    </Modal>
  );
}

/* ---------------- Invoice (printable GST tax invoice) ---------------- */
export function InvoiceModal({ paymentId, onClose }: { paymentId: number | null; onClose: () => void }) {
  const [d, setD] = useState<any>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setD(null); setErr(null); if (paymentId) get(`/sa/payments/${paymentId}/invoice`).then(setD).catch((e) => setErr(e.message)); }, [paymentId]);
  function print() {
    const el = document.getElementById('sa-invoice'); if (!el) return;
    const w = window.open('', '_blank', 'width=900,height=1000'); if (!w) return;
    w.document.write(`<html><head><title>${d.payment.invoice_no}</title><style>body{font-family:Inter,Arial,sans-serif;color:#0F0D2E;padding:32px;font-size:13px}table{width:100%;border-collapse:collapse}td,th{padding:8px;border-bottom:1px solid #ECEAF8;text-align:left}th{background:#FAF9FF;font-size:11px;text-transform:uppercase;color:#4B5065}.r{text-align:right}h1{font-size:22px;margin:0}.muted{color:#6B7086}.row{display:flex;justify-content:space-between;gap:24px}.box{flex:1}</style></head><body>${el.innerHTML}</body></html>`);
    w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
  }
  const p = d?.payment;
  return (
    <Modal open={!!paymentId} onClose={onClose} size="lg" title="Tax invoice" sub={p?.invoice_no}
      footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" icon="download" disabled={!d} onClick={print}>Download PDF</Button></>}>
      {err && <Banner tone="danger">{err}</Banner>}
      {!d && !err && <div className="loading-block"><span className="spinner" /></div>}
      {d && (
        <div id="sa-invoice" className="sa-invoice">
          <div className="row between top" style={{ gap: 24, flexWrap: 'wrap' }}>
            <div><h1 style={{ fontSize: 22 }}>Tax invoice</h1><div className="muted">{p.invoice_no} · {date(p.created_at)}</div></div>
            <div className="right"><b>{d.seller.name}</b><div className="muted small">{d.seller.address}</div><div className="small">GSTIN {d.seller.gstin} · PAN {d.seller.pan}</div></div>
          </div>
          <div className="row top" style={{ gap: 24, marginTop: 20, flexWrap: 'wrap' }}>
            <div className="grow"><div className="muted small">Billed to</div><b>{d.customer.name}</b><div className="small">{d.customer.address}</div>
              <div className="small">{d.customer.email} · {d.customer.mobile}</div><div className="small">GSTIN {d.customer.gstin || 'Unregistered'}</div></div>
            <div className="grow"><div className="muted small">Payment</div><div className="small">{p.method} · {p.txn_id}</div><div className="small">Status: {p.status}</div></div>
          </div>
          <table className="tbl" style={{ marginTop: 20 }}>
            <thead><tr><th>Description</th><th>SAC</th><th className="right r">Amount</th></tr></thead>
            <tbody>
              <tr><td>Real eState Guru {p.plan} plan · {p.duration}</td><td>{d.seller.sac}</td><td className="right r num">{inr(p.list_price)}</td></tr>
              {p.discount > 0 && <tr><td>Discount</td><td /><td className="right r num">− {inr(p.discount)}</td></tr>}
              {p.credit > 0 && <tr><td>Pro-rata credit</td><td /><td className="right r num">− {inr(p.credit)}</td></tr>}
              <tr><td>Taxable value</td><td /><td className="right r num">{inr(p.amount - p.tax)}</td></tr>
              {d.taxSplit.igst !== undefined ? <tr><td>IGST @ {d.gstPct}%</td><td /><td className="right r num">{inr(d.taxSplit.igst)}</td></tr>
                : <><tr><td>CGST @ {d.gstPct / 2}%</td><td /><td className="right r num">{inr(d.taxSplit.cgst)}</td></tr><tr><td>SGST @ {d.gstPct / 2}%</td><td /><td className="right r num">{inr(d.taxSplit.sgst)}</td></tr></>}
              <tr><td><b>Total paid</b></td><td /><td className="right r num"><b>{inr(p.amount)}</b></td></tr>
            </tbody>
          </table>
          <p className="muted small" style={{ marginTop: 16 }}>This is a computer-generated invoice and does not need a signature.</p>
        </div>
      )}
    </Modal>
  );
}

/* ---------------- Ticket status ---------------- */
export function TicketStatusModal({ ticketId, onClose, onSaved }: { ticketId: number | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast(); const can = useSaCan();
  const [t, setT] = useState<any>(null); const [meta, setMeta] = useState<{ users: any[]; ticketStatuses: string[] } | null>(null);
  const [status, setStatus] = useState(''); const [assignee, setAssignee] = useState(''); const [remark, setRemark] = useState(''); const [notifyRaiser, setNotify] = useState(true);
  const [reply, setReply] = useState(''); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const load = () => ticketId && get(`/sa/tickets/${ticketId}`).then((x) => { setT(x); setStatus(x.status === 'New' ? 'Open' : x.status); setAssignee(x.assignee_id ? String(x.assignee_id) : ''); });
  useEffect(() => { setT(null); setRemark(''); setReply(''); setErr(null); if (ticketId) { load(); get('/meta/platform').then(setMeta).catch(() => {}); } }, [ticketId]); // eslint-disable-line react-hooks/exhaustive-deps
  async function save() {
    if (!remark.trim()) { setErr('A remark to the customer is required'); return; }
    setBusy(true); setErr(null);
    try { await post(`/sa/tickets/${ticketId}/status`, { status, remark, assignee_id: assignee ? Number(assignee) : null, notifyRaiser }); toast.success(notifyRaiser ? 'Saved and raiser notified' : 'Status saved'); onSaved(); onClose(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  async function sendReply() {
    if (!reply.trim()) return;
    try { await post(`/sa/tickets/${ticketId}/reply`, { message: reply }); setReply(''); load(); toast.success('Reply sent'); } catch (e: any) { toast.error(e.message); }
  }
  const editable = can('tickets', 'edit');
  return (
    <Modal open={!!ticketId} onClose={onClose} size="lg" title={editable ? 'Update ticket status' : 'Ticket'}
      footer={editable ? <><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="send" loading={busy} onClick={save}>Save &amp; notify</Button></> : <Button onClick={onClose}>Close</Button>}>
      {!t ? <div className="loading-block"><span className="spinner" /></div> : <>
        <div className="sa-ticket-head">
          <div className="row wrap gap4"><b>{t.code}</b><Pill color="gray">{t.category}</Pill><Pill color={statusColor(t.priority)}>{t.priority}</Pill><Pill color={statusColor(t.status)}>{t.status}</Pill>
            {t.slaBreached && <Pill color="red">SLA breached</Pill>}</div>
          <h3 style={{ fontSize: 16, margin: '8px 0 4px' }}>{t.subject}</h3>
          <div className="slate">“{t.description}” — {t.raised_by_name}, <Link to={`/sa/customers/${t.company_id}`}>{t.company}</Link></div>
          <div className="small muted mt8">Raised {dateTime(t.created_at)} · SLA {t.slaHours} h · due {dateTime(t.slaDue.replace('T', ' ').slice(0, 19))}{t.attachment && <> · <a href={t.attachment} target="_blank" rel="noreferrer">Attachment</a></>}</div>
        </div>
        {t.events.length > 0 && (
          <div className="timeline">
            {t.events.map((e: any) => (
              <div key={e.id} className="tl-item">
                <span className="tl-ico"><Icon name={e.kind === 'reply' ? 'chat' : 'statusUpdate'} size={15} /></span>
                <div><div className="small"><b>{e.by_name}</b> {e.kind === 'status' ? <>set <Pill color={statusColor(e.status)}>{e.status}</Pill></> : e.by_side === 'platform' ? 'replied' : 'wrote'} · <span className="muted">{dateTime(e.created_at)}</span></div>
                  <div className="slate">{e.remark}</div></div>
              </div>
            ))}
          </div>
        )}
        {editable && <>
          <div className="form-grid two">
            <SelectInput label="New status" required value={status} onChange={(e) => setStatus(e.target.value)} options={meta?.ticketStatuses || [t.status]} />
            <SelectInput label="Assign to" value={assignee} onChange={(e) => setAssignee(e.target.value)} placeholder="Unassigned" options={(meta?.users || []).map((u) => ({ value: u.id, label: `${u.name}${u.designation ? ` (${u.designation})` : ''}` }))} />
          </div>
          <TextArea label="Remark to customer" required value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="We have reproduced the issue and are fixing it. Expected fix in 2 days." error={err} />
          <Checkbox label="Notify raiser by email and in-app" checked={notifyRaiser} onChange={setNotify} />
          <div className="row" style={{ alignItems: 'flex-end' }}>
            <TextInput className="grow" label="Quick reply (no status change)" value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Ask for more details…" />
            <Button icon="chat" onClick={sendReply} disabled={!reply.trim()}>Reply</Button>
          </div>
        </>}
      </>}
    </Modal>
  );
}
