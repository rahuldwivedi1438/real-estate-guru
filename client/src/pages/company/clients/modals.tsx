// Client finance dialogs: record payment, reminder, deal summary, financier, schedule, split, cancellation, statement.
import { useEffect, useMemo, useState } from 'react';
import { Banner, Button, FileDrop, IconButton, Modal, Segmented, SelectInput, TextArea, TextInput, useToast } from '../../../components/ui';
import { patch, post, put } from '../../../lib/api';
import { date, inr, todayStr, waHref } from '../../../lib/format';

export type Instalment = { id: number; label: string; due_date: string; amount: number; received: number; balance: number; status: string; sort: number };
export type Receipt = { id: number; date: string; amount: number; mode: string; reference: string | null; proof: string | null; instalment_label: string | null; by_name: string | null };
export type Finance = {
  netPayable: number; received: number; pending: number; overdue: number; chargesTotal: number;
  nextDue: { date: string; amount: number; label: string } | null; instalments: Instalment[]; receipts: Receipt[];
};
export type ClientFull = {
  id: number; code: string; name: string; mobile: string; email: string | null; project_id: number | null; project_name: string | null; unit_id: number | null; unit_label: string | null;
  deal_value: number; discount: number; other_charges: { label: string; amount: number }[]; token_amount: number; token_date: string | null; token_proof: string | null;
  hold_until: string | null; agreement_status: string; agreement_file: string | null; registry_date: string | null; assignee_id: number | null; second_assignee_id: number | null;
  assignee_name: string | null; second_assignee_name: string | null; status: string; financier_name: string | null; loan_sanctioned: number | null; loan_disbursed: number | null;
  loan_officer: string | null; cancel_reason: string | null; refund_amount: number | null; lead_id: number | null; created_at: string;
};

export const MODES = ['UPI', 'NEFT', 'RTGS', 'IMPS', 'Cheque', 'Demand draft', 'Cash', 'Card'];
type Done = () => void;

export function RecordPaymentModal({ open, onClose, client, finance, onDone, defaultInstalment }: { open: boolean; onClose: () => void; client: ClientFull; finance: Finance; onDone: Done; defaultInstalment?: number }) {
  const toast = useToast();
  const unpaid = finance.instalments.filter((i) => i.balance > 0);
  const [f, setF] = useState({ instalment_id: '', amount: '', date: todayStr(), mode: 'UPI', reference: '', proof: null as string | null });
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    const first = unpaid.find((i) => i.id === defaultInstalment) || unpaid[0];
    setF({ instalment_id: first ? String(first.id) : '', amount: first ? String(first.balance) : '', date: todayStr(), mode: 'UPI', reference: '', proof: null }); setErr(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const inst = unpaid.find((i) => String(i.id) === f.instalment_id);
  const amt = Number(f.amount) || 0;
  async function save() {
    if (!(amt > 0)) return setErr('Enter the amount received');
    if (!f.mode) return setErr('Pick the payment mode');
    setBusy(true); setErr(null);
    try {
      const r = await post(`/clients/${client.id}/receipts`, { ...f, instalment_id: f.instalment_id || null, amount: amt });
      toast.success(r.fullyPaid ? 'Payment recorded — client is fully paid' : 'Payment recorded'); onDone(); onClose();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title="Record payment received" sub={`${client.name} · ${[client.project_name, client.unit_label].filter(Boolean).join(' ')}`}
      footLeft={`Pending after this: ${inr(Math.max(0, finance.pending - amt))}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="check" loading={busy} onClick={save}>Save receipt</Button></>}>
      <div className="form-grid two">
        <SelectInput label="Against milestone" required span="all" value={f.instalment_id}
          onChange={(e) => { const i = unpaid.find((x) => String(x.id) === e.target.value); setF({ ...f, instalment_id: e.target.value, amount: i ? String(i.balance) : f.amount }); }}
          options={[...unpaid.map((i) => ({ value: i.id, label: `${i.label} · due ${date(i.due_date)} · ${inr(i.balance)} pending` })), { value: '', label: 'Not linked to a milestone (advance)' }]}
          hint={inst ? `${inr(inst.amount)} scheduled · ${inr(inst.received)} received so far` : undefined} />
        <TextInput label="Amount received (₹)" required type="number" min={1} inputMode="numeric" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })}
          hint={amt > 0 ? inr(amt) : undefined} />
        <TextInput label="Payment date" required type="date" max={todayStr()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        <SelectInput label="Mode" required value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })} options={MODES} />
        <TextInput label="Reference / UTR / cheque no." value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} placeholder="e.g. UTR 4521…891" />
        <div className="spanall"><FileDrop label="Proof (payment screenshot, cheque scan)" value={f.proof} onUploaded={(url) => setF({ ...f, proof: url })} /></div>
      </div>
      {inst && amt > inst.balance && <Banner tone="info">This is {inr(amt - inst.balance)} more than the milestone balance — the extra counts towards the total received.</Banner>}
      {err && <Banner tone="danger">{err}</Banner>}
    </Modal>
  );
}

export function fillTemplate(tpl: string, vals: Record<string, string>) {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => vals[k] ?? `{${k}}`);
}

export function ReminderModal({ open, onClose, client, finance, template, company, onDone, defaultInstalment }: { open: boolean; onClose: () => void; client: ClientFull; finance: Finance; template: string; company: string; onDone: Done; defaultInstalment?: number }) {
  const toast = useToast();
  const unpaid = finance.instalments.filter((i) => i.balance > 0);
  const [iid, setIid] = useState(''); const [channel, setChannel] = useState<'whatsapp' | 'email'>('whatsapp'); const [msg, setMsg] = useState('');
  const build = (id: string) => {
    const i = unpaid.find((x) => String(x.id) === id);
    return fillTemplate(template || 'Dear {name}, your instalment of {amount} for {unit} is due on {date}. — {company}', {
      name: client.name, amount: inr(i?.balance ?? finance.pending), unit: [client.project_name, client.unit_label].filter(Boolean).join(' '), date: i ? date(i.due_date) : '—', company,
    });
  };
  useEffect(() => {
    if (!open) return;
    const first = unpaid.find((i) => i.id === defaultInstalment) || unpaid.find((i) => i.status === 'Overdue') || unpaid[0];
    const id = first ? String(first.id) : ''; setIid(id); setMsg(build(id)); setChannel('whatsapp');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  async function send() {
    if (channel === 'whatsapp') window.open(waHref(client.mobile, msg), '_blank', 'noopener');
    else window.location.href = `mailto:${client.email || ''}?subject=${encodeURIComponent('Payment reminder')}&body=${encodeURIComponent(msg)}`;
    try { await post(`/clients/${client.id}/share`, { what: 'reminder', channel, instalment_id: iid || null }); toast.success('Reminder logged on the timeline'); onDone(); onClose(); }
    catch (e: any) { toast.error(e.message); }
  }
  return (
    <Modal open={open} onClose={onClose} title="Send payment reminder" sub="Goes from your own WhatsApp or email — logged on the client's timeline"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant={channel === 'whatsapp' ? 'whatsapp' : 'primary'} icon={channel === 'whatsapp' ? 'whatsapp' : 'mail'} onClick={send}>Send via {channel === 'whatsapp' ? 'WhatsApp' : 'email'}</Button></>}>
      {!unpaid.length && <Banner tone="ok">Nothing is pending on the schedule.</Banner>}
      <Segmented value={channel} onChange={setChannel} options={[{ value: 'whatsapp', label: 'WhatsApp' }, { value: 'email', label: 'Email' }]} label="Channel" />
      {channel === 'email' && !client.email && <Banner tone="warn">No email on file — add it in the Profile tab, or pick WhatsApp.</Banner>}
      <SelectInput label="Instalment" value={iid} onChange={(e) => { setIid(e.target.value); setMsg(build(e.target.value)); }}
        options={unpaid.map((i) => ({ value: i.id, label: `${i.label} · ${inr(i.balance)} · ${i.status === 'Overdue' ? 'overdue since' : 'due'} ${date(i.due_date)}` }))} placeholder={unpaid.length ? undefined : 'Total pending'} />
      <TextArea label="Message" value={msg} onChange={(e) => setMsg(e.target.value)} rows={4} />
    </Modal>
  );
}

export function DealModal({ open, onClose, client, onDone }: { open: boolean; onClose: () => void; client: ClientFull; onDone: Done }) {
  const toast = useToast();
  const [deal, setDeal] = useState(''); const [discount, setDiscount] = useState(''); const [hold, setHold] = useState('');
  const [charges, setCharges] = useState<{ label: string; amount: string }[]>([]);
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setDeal(String(client.deal_value || '')); setDiscount(String(client.discount || 0)); setHold(client.hold_until || '');
    setCharges(client.other_charges.map((c) => ({ label: c.label, amount: String(c.amount) }))); setErr(null);
  }, [open, client]);
  const net = (Number(deal) || 0) + charges.reduce((a, c) => a + (Number(c.amount) || 0), 0) - (Number(discount) || 0);
  async function save() {
    setBusy(true); setErr(null);
    try { await put(`/clients/${client.id}/deal`, { deal_value: Number(deal), discount: Number(discount) || 0, other_charges: charges.map((c) => ({ label: c.label, amount: Number(c.amount) || 0 })), hold_until: hold || null }); toast.success('Deal summary saved'); onDone(); onClose(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  const quick = ['Car parking', 'PLC (floor rise)', 'Club membership', 'GST (5%)', 'Stamp duty (6%)', 'Registration'];
  return (
    <Modal open={open} onClose={onClose} title="Deal summary" size="lg" footLeft={<>Net payable <b className="num">{inr(net)}</b></>}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={save}>Save</Button></>}>
      <div className="form-grid">
        <TextInput label="Base price / deal value (₹)" required type="number" value={deal} onChange={(e) => setDeal(e.target.value)} hint={inr(Number(deal) || 0)} />
        <TextInput label="Discount (₹)" type="number" min={0} value={discount} onChange={(e) => setDiscount(e.target.value)} hint={inr(Number(discount) || 0)} />
        <TextInput label="Unit hold until" type="date" value={hold} onChange={(e) => setHold(e.target.value)} />
      </div>
      <div className="col">
        <b>Other charges</b>
        {charges.map((c, i) => (
          <div key={i} className="row">
            <input className="input" aria-label="Charge" value={c.label} onChange={(e) => setCharges(charges.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)))} placeholder="e.g. Car parking" />
            <input className="input" aria-label="Amount" type="number" min={0} style={{ maxWidth: 180 }} value={c.amount} onChange={(e) => setCharges(charges.map((x, k) => (k === i ? { ...x, amount: e.target.value } : x)))} placeholder="₹" />
            <IconButton icon="trash" label="Remove charge" onClick={() => setCharges(charges.filter((_, k) => k !== i))} />
          </div>
        ))}
        <div className="row wrap">
          <Button size="sm" icon="plus" onClick={() => setCharges([...charges, { label: '', amount: '' }])}>Add charge</Button>
          {quick.filter((q) => !charges.some((c) => c.label === q)).map((q) => (
            <button key={q} type="button" className="chip" onClick={() => {
              const pct = /\((\d+)%\)/.exec(q)?.[1];
              setCharges([...charges, { label: q, amount: pct ? String(Math.round((Number(deal) || 0) * Number(pct) / 100)) : '' }]);
            }}>+ {q}</button>
          ))}
        </div>
      </div>
      {err && <Banner tone="danger">{err}</Banner>}
    </Modal>
  );
}

export function FinancierModal({ open, onClose, client, onDone }: { open: boolean; onClose: () => void; client: ClientFull; onDone: Done }) {
  const toast = useToast();
  const [f, setF] = useState({ financier_name: '', loan_sanctioned: '', loan_disbursed: '', loan_officer: '' });
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setF({ financier_name: client.financier_name || '', loan_sanctioned: client.loan_sanctioned != null ? String(client.loan_sanctioned) : '', loan_disbursed: client.loan_disbursed != null ? String(client.loan_disbursed) : '', loan_officer: client.loan_officer || '' }); setErr(null); } }, [open, client]);
  async function save() {
    setBusy(true); setErr(null);
    try { await put(`/clients/${client.id}/financier`, f); toast.success('Financier details saved'); onDone(); onClose(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title="Financier (bank / NBFC)" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={save}>Save</Button></>}>
      <div className="form-grid two">
        <TextInput label="Financier" span="all" list="reg-financiers" value={f.financier_name} onChange={(e) => setF({ ...f, financier_name: e.target.value })} placeholder="Leave empty if self-funded" />
        <datalist id="reg-financiers">{['HDFC Bank', 'SBI Home Loans', 'ICICI Bank', 'Axis Bank', 'LIC Housing Finance', 'Bajaj Housing Finance', 'Kotak Mahindra Bank'].map((x) => <option key={x} value={x} />)}</datalist>
        <TextInput label="Loan sanctioned (₹)" type="number" min={0} value={f.loan_sanctioned} onChange={(e) => setF({ ...f, loan_sanctioned: e.target.value })} hint={f.loan_sanctioned ? inr(Number(f.loan_sanctioned)) : undefined} />
        <TextInput label="Amount disbursed (₹)" type="number" min={0} value={f.loan_disbursed} onChange={(e) => setF({ ...f, loan_disbursed: e.target.value })} hint={f.loan_disbursed ? inr(Number(f.loan_disbursed)) : undefined} />
        <TextInput label="Loan officer (name · mobile)" span="all" value={f.loan_officer} onChange={(e) => setF({ ...f, loan_officer: e.target.value })} />
      </div>
      {err && <Banner tone="danger">{err}</Banner>}
    </Modal>
  );
}

export function InstalmentModal({ open, onClose, client, instalment, onDone }: { open: boolean; onClose: () => void; client: ClientFull; instalment: Instalment | null; onDone: Done }) {
  const toast = useToast();
  const [f, setF] = useState({ label: '', due_date: '', amount: '' });
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setF(instalment ? { label: instalment.label, due_date: instalment.due_date, amount: String(instalment.amount) } : { label: '', due_date: '', amount: '' }); setErr(null); } }, [open, instalment]);
  async function save() {
    setBusy(true); setErr(null);
    try {
      const body = { ...f, amount: Number(f.amount) };
      if (instalment) await patch(`/clients/${client.id}/instalments/${instalment.id}`, body); else await post(`/clients/${client.id}/instalments`, body);
      toast.success(instalment ? 'Milestone updated' : 'Milestone added'); onDone(); onClose();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  const pct = (p: number) => setF({ ...f, amount: String(Math.round((client.deal_value * p) / 100)) });
  return (
    <Modal open={open} onClose={onClose} title={instalment ? 'Edit milestone' : 'Add milestone'} size="sm"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={save}>Save</Button></>}>
      <TextInput label="Milestone" required value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="e.g. Plinth (15%) or Slab 5" list="reg-milestones" />
      <datalist id="reg-milestones">{['On booking (10%)', 'On agreement (20%)', 'Plinth (15%)', 'Slab 5 (10%)', 'Slab 10 (10%)', 'Brickwork (10%)', 'On possession (25%)'].map((x) => <option key={x} value={x} />)}</datalist>
      <TextInput label="Due date" required type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} />
      <TextInput label="Amount (₹)" required type="number" min={1} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} hint={f.amount ? inr(Number(f.amount)) : undefined} />
      <div className="row wrap small">% of deal value: {[5, 10, 15, 20, 25].map((p) => <button key={p} type="button" className="chip" onClick={() => pct(p)}>{p}%</button>)}</div>
      {err && <Banner tone="danger">{err}</Banner>}
    </Modal>
  );
}

export function SplitModal({ open, onClose, client, finance, onDone }: { open: boolean; onClose: () => void; client: ClientFull; finance: Finance; onDone: Done }) {
  const toast = useToast();
  const scheduled = finance.instalments.reduce((a, i) => a + i.amount, 0);
  const remaining = finance.netPayable - scheduled;
  const [f, setF] = useState({ count: '4', every_months: '3', start_date: '', label: 'Instalment' });
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setErr(null); setF((x) => ({ ...x, start_date: x.start_date || todayStr() })); } }, [open]);
  const each = Number(f.count) > 0 ? Math.floor(remaining / Number(f.count)) : 0;
  async function save() {
    setBusy(true); setErr(null);
    try { await post(`/clients/${client.id}/instalments/split`, { ...f, count: Number(f.count), every_months: Number(f.every_months) }); toast.success('Instalments added'); onDone(); onClose(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title="Split into equal instalments" sub={`Net payable ${inr(finance.netPayable)} · already scheduled ${inr(scheduled)}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={save} disabled={remaining <= 0}>Create instalments</Button></>}>
      {remaining <= 0 ? <Banner tone="ok">The full net payable is already scheduled. Edit or delete milestones to change it.</Banner>
        : <Banner tone="violet">{inr(remaining)} is not yet on the schedule.</Banner>}
      <div className="form-grid two">
        <TextInput label="Number of instalments" type="number" min={1} max={60} value={f.count} onChange={(e) => setF({ ...f, count: e.target.value })} hint={each > 0 ? `≈ ${inr(each)} each` : undefined} />
        <SelectInput label="Every" value={f.every_months} onChange={(e) => setF({ ...f, every_months: e.target.value })} options={[1, 2, 3, 6, 12].map((m) => ({ value: String(m), label: m === 1 ? 'month' : `${m} months` }))} />
        <TextInput label="First due date" type="date" value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value })} />
        <TextInput label="Name" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} hint="Named “Instalment 1 of 4”, …" />
      </div>
      {err && <Banner tone="danger">{err}</Banner>}
    </Modal>
  );
}

export function CancelBookingModal({ open, onClose, client, finance, onDone }: { open: boolean; onClose: () => void; client: ClientFull; finance: Finance | null; onDone: Done }) {
  const toast = useToast();
  const [reason, setReason] = useState(''); const [refund, setRefund] = useState('');
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setReason(''); setRefund(String(finance?.received ?? client.token_amount ?? 0)); setErr(null); } }, [open, finance, client]);
  async function save() {
    if (!reason.trim()) return setErr('Enter the cancellation reason');
    setBusy(true); setErr(null);
    try { await post(`/clients/${client.id}/cancel`, { reason, refund_amount: Number(refund) || 0 }); toast.success('Booking cancelled — unit is available again'); onDone(); onClose(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title="Cancel booking" size="sm"
      footer={<><Button onClick={onClose}>Keep booking</Button><Button variant="danger" loading={busy} onClick={save}>Cancel booking</Button></>}>
      <Banner tone="warn">{client.unit_label ? `${client.unit_label} goes back to Available.` : 'The unit goes back to Available.'} This can't be undone.</Banner>
      <TextArea label="Reason" required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Buyer relocated, loan rejected" />
      <TextInput label="Refund amount (₹)" type="number" min={0} value={refund} onChange={(e) => setRefund(e.target.value)} hint={finance ? `${inr(finance.received)} received so far` : undefined} />
      {err && <Banner tone="danger">{err}</Banner>}
    </Modal>
  );
}

/** Opens a printable payment statement (Print → Save as PDF). */
export function printStatement(client: ClientFull, finance: Finance, company: string) {
  const w = window.open('', '_blank');
  if (!w) return false;
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
  const rows = finance.instalments.map((i) => `<tr><td>${esc(i.label)}</td><td>${date(i.due_date)}</td><td class="r">${inr(i.amount)}</td><td class="r">${inr(i.received)}</td><td class="r">${inr(i.balance)}</td><td>${esc(i.status)}</td></tr>`).join('');
  const recs = finance.receipts.map((r) => `<tr><td>${date(r.date)}</td><td>${esc(r.instalment_label || 'Advance')}</td><td>${esc(r.mode)}</td><td>${esc(r.reference || '')}</td><td class="r">${inr(r.amount)}</td></tr>`).join('');
  const charges = client.other_charges.map((c) => `<tr><td>${esc(c.label)}</td><td class="r">${inr(c.amount)}</td></tr>`).join('');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Payment statement – ${esc(client.name)}</title>
  <style>body{font-family:Inter,system-ui,sans-serif;color:#0F0D2E;margin:32px;font-size:13px}h1{font-size:22px;margin:0}h2{font-size:15px;margin:24px 0 8px}
  table{width:100%;border-collapse:collapse}td,th{padding:7px 8px;border-bottom:1px solid #ECEAF8;text-align:left}th{background:#FAF9FF;font-size:11px;text-transform:uppercase;color:#4B5065}
  .r{text-align:right}.muted{color:#6B7086}.kpis{display:flex;gap:24px;margin-top:16px}.kpis b{display:block;font-size:17px}.top{display:flex;justify-content:space-between;border-bottom:3px solid #6A3BF0;padding-bottom:12px}
  @media print{button{display:none}}</style></head><body>
  <div class="top"><div><h1>Payment statement</h1><div class="muted">${esc(company)} · generated ${date(todayStr())}</div></div><button onclick="print()">Print / Save PDF</button></div>
  <p><b>${esc(client.name)}</b> · ${esc(client.mobile)}<br>${esc([client.project_name, client.unit_label].filter(Boolean).join(' · '))} · ${esc(client.code)} · booked ${date(client.token_date)}</p>
  <div class="kpis"><div>Net payable<b>${inr(finance.netPayable)}</b></div><div>Received<b>${inr(finance.received)}</b></div><div>Pending<b>${inr(finance.pending)}</b></div><div>Overdue<b>${inr(finance.overdue)}</b></div></div>
  <h2>Deal summary</h2><table><tr><td>Base price</td><td class="r">${inr(client.deal_value)}</td></tr>${charges}<tr><td>Discount</td><td class="r">− ${inr(client.discount)}</td></tr><tr><th>Net payable</th><th class="r">${inr(finance.netPayable)}</th></tr></table>
  <h2>Payment schedule</h2><table><tr><th>Milestone</th><th>Due</th><th class="r">Amount</th><th class="r">Received</th><th class="r">Balance</th><th>Status</th></tr>${rows}</table>
  <h2>Receipts</h2><table><tr><th>Date</th><th>Against</th><th>Mode</th><th>Reference</th><th class="r">Amount</th></tr>${recs || '<tr><td colspan="5" class="muted">No receipts yet</td></tr>'}</table>
  <p class="muted" style="margin-top:24px">This is a system-generated statement.</p></body></html>`);
  w.document.close();
  return true;
}

export function statementText(client: ClientFull, finance: Finance, company: string) {
  const lines = finance.instalments.map((i) => `• ${i.label} (${date(i.due_date)}): ${inr(i.amount)} — ${i.status}`);
  return `Payment statement — ${client.name}\n${[client.project_name, client.unit_label].filter(Boolean).join(' · ')}\n\nNet payable: ${inr(finance.netPayable)}\nReceived: ${inr(finance.received)}\nPending: ${inr(finance.pending)}${finance.nextDue ? `\nNext due: ${inr(finance.nextDue.amount)} on ${date(finance.nextDue.date)}` : ''}\n\n${lines.join('\n')}\n\n— ${company}`;
}

export function ShareModal({ open, onClose, client, finance, company, canFinance, onDone }: { open: boolean; onClose: () => void; client: ClientFull; finance: Finance | null; company: string; canFinance: boolean; onDone: Done }) {
  const toast = useToast();
  const options = useMemo(() => [
    ...(canFinance && finance ? [{ value: 'statement', label: 'Payment statement' }] : []),
    ...(client.agreement_file ? [{ value: 'agreement', label: 'Agreement' }] : []),
    { value: 'details', label: 'Booking details' },
  ], [canFinance, finance, client.agreement_file]);
  const [what, setWhat] = useState('details');
  useEffect(() => { if (open) setWhat(options[0].value); }, [open, options]);
  const text = what === 'statement' && finance ? statementText(client, finance, company)
    : what === 'agreement' ? `Dear ${client.name}, please find your agreement for ${[client.project_name, client.unit_label].filter(Boolean).join(' ')}: ${window.location.origin}${client.agreement_file}\n— ${company}`
      : `Dear ${client.name}, thank you for booking ${[client.project_name, client.unit_label].filter(Boolean).join(' ')} with ${company}. Booking ref ${client.code}, token ${inr(client.token_amount)} on ${date(client.token_date)}.`;
  async function log(channel: string) { try { await post(`/clients/${client.id}/share`, { what, channel }); onDone(); } catch (e: any) { toast.error(e.message); } }
  return (
    <Modal open={open} onClose={onClose} title="Share with client" sub="Sends from your own WhatsApp or email account"
      footer={<>
        <Button icon="copy" onClick={async () => { try { await navigator.clipboard.writeText(text); toast.success('Copied'); log('copy'); } catch { toast.error('Copy failed'); } }}>Copy</Button>
        {what === 'statement' && finance && <Button icon="download" onClick={() => { printStatement(client, finance, company); log('pdf'); }}>Print / PDF</Button>}
        <Button icon="mail" onClick={() => { window.location.href = `mailto:${client.email || ''}?subject=${encodeURIComponent(options.find((o) => o.value === what)?.label || 'Details')}&body=${encodeURIComponent(text)}`; log('email'); onClose(); }}>Email</Button>
        <Button variant="whatsapp" icon="whatsapp" onClick={() => { window.open(waHref(client.mobile, text), '_blank', 'noopener'); log('whatsapp'); onClose(); }}>WhatsApp</Button>
      </>}>
      <Segmented value={what} onChange={setWhat} options={options} label="What to share" />
      <pre style={{ whiteSpace: 'pre-wrap', background: 'var(--soft)', border: '1px solid var(--border)', borderRadius: 12, padding: 14, margin: 0, fontFamily: 'inherit', fontSize: 13, maxHeight: 300, overflow: 'auto' }}>{text}</pre>
    </Modal>
  );
}
