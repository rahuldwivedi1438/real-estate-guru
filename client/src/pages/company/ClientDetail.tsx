// Client details & finance (PRD §6.5, §6.6) — matches ad-client-detail / ad-add-receipt.
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Page } from '../../layouts/Shell';
import {
  Avatar, Banner, Button, Card, ConfirmDialog, ErrorState, Empty, FileDrop, IconButton, Kpi, KV, Loading, PageHeader, Pill, SelectInput, Tabs, TextArea, TextInput, useToast,
} from '../../components/ui';
import { Icon, type IconName } from '../../components/Icon';
import { useAuth } from '../../lib/auth';
import { useFetch } from '../../lib/hooks';
import { useMeta, statusColor } from '../../lib/meta';
import { del, patch, post } from '../../lib/api';
import { ago, date, dateTime, inr, inrShort, telHref, waHref } from '../../lib/format';
import {
  CancelBookingModal, DealModal, FinancierModal, InstalmentModal, RecordPaymentModal, ReminderModal, ShareModal, SplitModal, printStatement,
  type ClientFull, type Finance, type Instalment,
} from './clients/modals';

type Detail = {
  client: ClientFull; unit: { id: number; code: string; type: string; area: string | null; price: number; status: string } | null;
  lead: { id: number; name: string; source: string; status: string; created_at: string } | null;
  activities: { id: number; type: string; text: string; by_name: string; created_at: string }[];
  history: { id: number; from_status: string; to_status: string; reason: string; proof: string | null; by_name: string; created_at: string }[];
  access: { edit: boolean; assign: boolean; share: boolean; cancel: boolean; finance: { view: boolean; edit: boolean; share: boolean } };
  statuses: string[]; finance?: Finance;
};
type Tab = 'finance' | 'profile' | 'history' | 'documents';
const ACT_ICON: Record<string, IconName> = { call: 'phone', note: 'edit', visit: 'pin', share: 'share', assign: 'assign', followup: 'clock', status: 'statusUpdate', whatsapp: 'whatsapp', email: 'mail', token: 'rupee', create: 'plus' };

export default function ClientDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { meta } = useMeta();
  const toast = useToast();
  const { data, error, loading, reload } = useFetch<Detail>(`/clients/${id}`);
  const [tab, setTab] = useState<Tab | null>(null);
  const [modal, setModal] = useState<null | 'pay' | 'remind' | 'deal' | 'fin' | 'inst' | 'split' | 'cancel' | 'share'>(null);
  const [inst, setInst] = useState<Instalment | null>(null);
  const [defInst, setDefInst] = useState<number | undefined>();
  const [delInst, setDelInst] = useState<Instalment | null>(null);
  const [editSchedule, setEditSchedule] = useState(false);

  if (error) return <Page><ErrorState message={error} onRetry={reload} /></Page>;
  if (!data) return <Page><Loading /></Page>;
  const { client: c, finance: f, access } = data;
  const company = user?.company?.name || '';
  const fa = access.finance;
  const cur: Tab = tab || (fa.view ? 'finance' : 'profile');
  const cancelled = c.status === 'Cancelled';
  const template = meta?.settings.messageTemplates?.paymentReminder || '';
  const tabs = [...(fa.view ? [{ value: 'finance' as Tab, label: 'Finance' }] : []), { value: 'profile' as Tab, label: 'Profile' }, { value: 'history' as Tab, label: 'Lead history' }, { value: 'documents' as Tab, label: 'Documents' }];
  const paidPct = f && f.netPayable ? Math.round((f.received / f.netPayable) * 100) : 0;

  return (
    <Page>
      <PageHeader title="Client details" crumbs={[{ label: company, to: '/dashboard' }, { label: 'Clients', to: '/clients' }, { label: c.name }]} />
      <section className="card" style={{ opacity: loading ? 0.7 : 1 }}>
        <div className="row between wrap gap16">
          <div className="row gap12" style={{ minWidth: 0 }}>
            <Avatar name={c.name} size={56} />
            <div style={{ minWidth: 0 }}>
              <div className="row wrap"><h2 style={{ fontSize: 20, fontWeight: 800 }}>{c.name}</h2>
                <Pill color={statusColor(f && f.overdue > 0 && !cancelled ? 'Overdue' : c.status)}>{f && f.overdue > 0 && !cancelled ? 'Overdue' : c.status}</Pill>
                <Pill color={c.agreement_status === 'Signed' ? 'green' : 'amber'}>Agreement: {c.agreement_status}</Pill></div>
              <div className="small slate mt8">{c.code} · {[c.project_name, c.unit_label].filter(Boolean).join(' ')} · token {date(c.token_date)}</div>
              <div className="row wrap small mt8">
                <a href={telHref(c.mobile)} className="row gap4"><Icon name="phone" size={14} />{c.mobile}</a>
                {c.email && <a href={`mailto:${c.email}`} className="row gap4"><Icon name="mail" size={14} />{c.email}</a>}
              </div>
            </div>
          </div>
          <div className="toolbar">
            {(access.share || fa.share) && <Button icon="share" onClick={() => setModal('share')}>{fa.share ? 'Share statement' : 'Share'}</Button>}
            {fa.share && f && !cancelled && <Button icon="remind" onClick={() => { setDefInst(undefined); setModal('remind'); }}>Send reminder</Button>}
            {fa.edit && f && !cancelled && <Button variant="primary" icon="plus" onClick={() => { setDefInst(undefined); setModal('pay'); }}>Record payment</Button>}
          </div>
        </div>
      </section>

      {cancelled && <Banner tone="danger">Booking cancelled — {c.cancel_reason}. Refund {inr(c.refund_amount)}. The unit is available again.</Banner>}

      {f ? (
        <div className="grid g4">
          <Kpi label="Deal value" value={inrShort(f.netPayable)} hint="Net payable incl. charges" icon="rupee" />
          <Kpi label="Received" value={inrShort(f.received)} hint={`${paidPct}% of deal`} icon="wallet" tone="green" />
          <Kpi label="Pending" value={inrShort(f.pending)} hint={f.overdue > 0 ? <span style={{ color: 'var(--danger)' }}>{inrShort(f.overdue)} overdue</span> : f.nextDue ? `Next due ${date(f.nextDue.date)}` : 'Nothing due'} icon="clock" tone={f.overdue > 0 ? 'red' : 'amber'} />
          <Kpi label="Bank loan" value={c.financier_name ? inrShort(c.loan_sanctioned || 0) : 'Self-funded'} hint={c.financier_name ? `${c.financier_name} · ${inrShort(c.loan_disbursed || 0)} disbursed` : 'No financier'} icon="bank" tone="blue" />
        </div>
      ) : (
        <div className="grid g3">
          <Kpi label="Deal value" value={inrShort(c.deal_value)} icon="rupee" />
          <Kpi label="Token received" value={inrShort(c.token_amount)} hint={date(c.token_date)} icon="wallet" tone="green" />
          <Kpi label="Unit" value={c.unit_label || '—'} hint={c.project_name || ''} icon="building" tone="blue" />
        </div>
      )}

      <div className="col gap12">
        <Tabs value={cur} onChange={setTab} options={tabs} />
        {!fa.view && <div className="small muted">Finance details are visible only to roles granted in Settings → Finance access.</div>}
      </div>

      {cur === 'finance' && f && (
        <div className="grid g21" style={{ alignItems: 'start' }}>
          <div className="col gap16">
            <Card title="Payment schedule" sub={`${f.instalments.length} milestone${f.instalments.length === 1 ? '' : 's'} · ${inr(f.instalments.reduce((a, i) => a + i.amount, 0))} scheduled of ${inr(f.netPayable)}`}
              actions={fa.edit && !cancelled && (editSchedule ? <>
                <Button size="sm" icon="plus" onClick={() => { setInst(null); setModal('inst'); }}>Add milestone</Button>
                <Button size="sm" onClick={() => setModal('split')}>Split balance</Button>
                <Button size="sm" variant="primary" onClick={() => setEditSchedule(false)}>Done</Button>
              </> : <Button size="sm" icon="edit" onClick={() => setEditSchedule(true)}>Edit schedule</Button>)}>
              {!f.instalments.length ? <Empty icon="calendar" title="No payment schedule yet">{fa.edit && 'Add milestones or split the balance into instalments.'}</Empty> : (
                <div className="table-wrap inner">
                  <table className="tbl">
                    <thead><tr><th>Milestone</th><th>Due date</th><th className="right">Amount</th><th className="right">Received</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
                    <tbody>{f.instalments.map((i) => (
                      <tr key={i.id}>
                        <td className="cell-main">{i.label}</td>
                        <td className="nowrap">{date(i.due_date)}</td>
                        <td className="right num nowrap">{inr(i.amount)}</td>
                        <td className="right num nowrap">{i.received ? inr(i.received) : '—'}</td>
                        <td><Pill color={statusColor(i.status === 'Due today' ? 'Due' : i.status === 'Paid' ? 'Paid' : i.status)}>{i.status}</Pill></td>
                        <td className="actions">
                          {editSchedule ? <>
                            <IconButton icon="edit" label={`Edit ${i.label}`} onClick={() => { setInst(i); setModal('inst'); }} />
                            <IconButton icon="trash" label={`Delete ${i.label}`} onClick={() => setDelInst(i)} />
                          </> : i.balance > 0 && !cancelled && <>
                            {fa.edit && <Button size="sm" onClick={() => { setDefInst(i.id); setModal('pay'); }}>Record</Button>}
                            {fa.share && (i.status === 'Overdue' || i.status === 'Due today' || i.status === 'Due') && <IconButton icon="remind" label={`Remind about ${i.label}`} onClick={() => { setDefInst(i.id); setModal('remind'); }} />}
                          </>}
                        </td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
            </Card>
            <Card title="Receipts" sub={`${inr(f.received)} received`} actions={<Button size="sm" icon="download" onClick={() => { if (!printStatement(c, f, company)) toast.error('Allow pop-ups to open the statement'); }}>Statement</Button>}>
              {!f.receipts.length ? <Empty icon="receipt" title="No payments recorded yet" /> : (
                <div className="table-wrap inner">
                  <table className="tbl">
                    <thead><tr><th>Date</th><th className="right">Amount</th><th>Against</th><th>Mode</th><th>Reference</th><th>Proof</th>{user?.base && ['admin', 'director'].includes(user.base) && fa.edit && <th />}</tr></thead>
                    <tbody>{f.receipts.map((r) => (
                      <tr key={r.id}>
                        <td className="nowrap">{date(r.date)}</td>
                        <td className="right num nowrap strong">{inr(r.amount)}</td>
                        <td className="small">{r.instalment_label || 'Advance'}</td>
                        <td>{r.mode}</td>
                        <td className="small slate">{r.reference || '—'}</td>
                        <td>{r.proof ? <a href={r.proof} target="_blank" rel="noreferrer">View</a> : <Pill color="green">Recorded</Pill>}</td>
                        {user?.base && ['admin', 'director'].includes(user.base) && fa.edit && <td><ReceiptDelete clientId={c.id} receiptId={r.id} onDone={reload} /></td>}
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
          <div className="col gap16">
            <Card title="Deal summary" actions={fa.edit && !cancelled && <IconButton icon="edit" label="Edit deal summary" onClick={() => setModal('deal')} />}>
              <div className="col gap4">
                <Line k="Base price" v={inr(c.deal_value)} />
                {c.other_charges.map((x, i) => <Line key={i} k={x.label} v={inr(x.amount)} />)}
                {!!c.discount && <Line k="Discount" v={`− ${inr(c.discount)}`} />}
                <div style={{ borderTop: '1px solid var(--border)', margin: '6px 0' }} />
                <Line k={<b>Net payable</b>} v={<b>{inr(f.netPayable)}</b>} />
                {c.hold_until && <div className="small muted mt8">Unit hold till {date(c.hold_until)}</div>}
              </div>
            </Card>
            <Card title="Financier" actions={fa.edit && !cancelled && <IconButton icon="edit" label="Edit financier" onClick={() => setModal('fin')} />}>
              {c.financier_name ? (
                <KV items={[
                  ['Financier', c.financier_name], ['Loan sanctioned', inr(c.loan_sanctioned)], ['Disbursed', inr(c.loan_disbursed)],
                  ['Pending disbursement', inr(Math.max(0, (c.loan_sanctioned || 0) - (c.loan_disbursed || 0)))], ['Loan officer', c.loan_officer || '—'],
                ]} />
              ) : <div className="slate">Self-funded — no bank or NBFC loan.</div>}
            </Card>
            <AgreementCard c={c} canEdit={access.edit && !cancelled} canShare={access.share} onShare={() => setModal('share')} onDone={reload} />
          </div>
        </div>
      )}

      {cur === 'profile' && <ProfileTab data={data} onDone={reload} onCancel={() => setModal('cancel')} />}
      {cur === 'history' && <HistoryTab data={data} onDone={reload} />}
      {cur === 'documents' && (
        <div className="grid g2">
          <AgreementCard c={c} canEdit={access.edit && !cancelled} canShare={access.share} onShare={() => setModal('share')} onDone={reload} />
          <Card title="Other documents">
            <div className="list">
              <DocRow label="Token proof" url={c.token_proof} />
              {f?.receipts.filter((r) => r.proof).map((r) => <DocRow key={r.id} label={`Payment proof · ${date(r.date)} · ${inr(r.amount)}`} url={r.proof} />)}
              {data.history.filter((h) => h.proof).map((h) => <DocRow key={h.id} label={`Status proof · ${h.to_status}`} url={h.proof} />)}
            </div>
          </Card>
        </div>
      )}

      {f && <>
        <RecordPaymentModal open={modal === 'pay'} onClose={() => setModal(null)} client={c} finance={f} onDone={reload} defaultInstalment={defInst} />
        <ReminderModal open={modal === 'remind'} onClose={() => setModal(null)} client={c} finance={f} template={template} company={company} onDone={reload} defaultInstalment={defInst} />
        <SplitModal open={modal === 'split'} onClose={() => setModal(null)} client={c} finance={f} onDone={reload} />
      </>}
      <DealModal open={modal === 'deal'} onClose={() => setModal(null)} client={c} onDone={reload} />
      <FinancierModal open={modal === 'fin'} onClose={() => setModal(null)} client={c} onDone={reload} />
      <InstalmentModal open={modal === 'inst'} onClose={() => setModal(null)} client={c} instalment={inst} onDone={reload} />
      <CancelBookingModal open={modal === 'cancel'} onClose={() => setModal(null)} client={c} finance={f || null} onDone={reload} />
      <ShareModal open={modal === 'share'} onClose={() => setModal(null)} client={c} finance={f || null} company={company} canFinance={fa.share} onDone={reload} />
      <ConfirmDialog open={!!delInst} onClose={() => setDelInst(null)} title="Delete milestone?" danger confirmLabel="Delete"
        message={delInst ? `${delInst.label} · ${inr(delInst.amount)} will be removed from the schedule.` : ''}
        onConfirm={async () => { await del(`/clients/${c.id}/instalments/${delInst!.id}`); toast.success('Milestone deleted'); reload(); }} />
    </Page>
  );
}

const Line = ({ k, v }: { k: React.ReactNode; v: React.ReactNode }) => <div className="row between"><span className="slate">{k}</span><span className="num">{v}</span></div>;
const DocRow = ({ label, url }: { label: string; url: string | null }) => (
  <div className="list-item"><Icon name="file" size={18} /><span className="grow">{label}</span>{url ? <a className="btn btn-secondary btn-sm" href={url} target="_blank" rel="noreferrer" download>Download</a> : <span className="muted small">Not uploaded</span>}</div>
);

function ReceiptDelete({ clientId, receiptId, onDone }: { clientId: number; receiptId: number; onDone: () => void }) {
  const [open, setOpen] = useState(false); const toast = useToast();
  return <>
    <IconButton icon="trash" label="Delete receipt" onClick={() => setOpen(true)} />
    <ConfirmDialog open={open} onClose={() => setOpen(false)} title="Delete receipt?" danger confirmLabel="Delete" message="The amount comes off the client's received total. This is logged."
      onConfirm={async () => { await del(`/clients/${clientId}/receipts/${receiptId}`); toast.success('Receipt deleted'); onDone(); }} />
  </>;
}

function AgreementCard({ c, canEdit, canShare, onShare, onDone }: { c: ClientFull; canEdit: boolean; canShare: boolean; onShare: () => void; onDone: () => void }) {
  const toast = useToast(); const [up, setUp] = useState(false);
  async function save(url: string | null) {
    if (!url) return;
    try { await patch(`/clients/${c.id}`, { agreement_file: url, agreement_status: 'Signed' }); toast.success('Agreement uploaded'); setUp(false); onDone(); } catch (e: any) { toast.error(e.message); }
  }
  return (
    <Card title="Agreement">
      {c.agreement_file ? (
        <div className="col gap12">
          <div className="row"><Icon name="file" size={20} /><span className="grow strong">Agreement for sale – {c.agreement_status.toLowerCase()}.{c.agreement_file.split('.').pop()}</span></div>
          <div className="row wrap">
            <a className="btn btn-secondary btn-sm" href={c.agreement_file} target="_blank" rel="noreferrer" download><Icon name="download" size={16} />Download</a>
            {canShare && <Button size="sm" icon="share" onClick={onShare}>Share</Button>}
            {canEdit && <Button size="sm" icon="upload" onClick={() => setUp(!up)}>Replace</Button>}
          </div>
        </div>
      ) : <div className="slate mb8">No signed agreement uploaded yet.</div>}
      {canEdit && (up || !c.agreement_file) && <div className="mt8"><FileDrop label="Upload signed agreement" hint="PDF, up to 10 MB" onUploaded={save} accept=".pdf,.png,.jpg,.jpeg,.doc,.docx" /></div>}
    </Card>
  );
}

function ProfileTab({ data, onDone, onCancel }: { data: Detail; onDone: () => void; onCancel: () => void }) {
  const { client: c, access, unit, lead } = data;
  const { meta } = useMeta(); const toast = useToast();
  const [f, setF] = useState({ email: c.email || '', status: c.status, agreement_status: c.agreement_status, registry_date: c.registry_date || '', hold_until: c.hold_until || '', assignee_id: String(c.assignee_id || ''), second_assignee_id: String(c.second_assignee_id || '') });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const cancelled = c.status === 'Cancelled';
  const people = (meta?.employees || []).filter((e) => e.status === 'Active' && (meta?.assignable.includes(e.id) || e.id === c.assignee_id || e.id === c.second_assignee_id));
  const editable = access.edit && !cancelled;
  async function save() {
    setBusy(true); setErr(null);
    try {
      const body: Record<string, unknown> = { email: f.email, status: f.status, agreement_status: f.agreement_status, registry_date: f.registry_date || null, hold_until: f.hold_until || null };
      if (access.assign) { body.assignee_id = f.assignee_id ? Number(f.assignee_id) : null; body.second_assignee_id = f.second_assignee_id ? Number(f.second_assignee_id) : null; }
      await patch(`/clients/${c.id}`, body); toast.success('Client updated'); onDone();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <div className="grid g12" style={{ alignItems: 'start' }}>
      <div className="col gap16">
        <Card title="Booking">
          <KV items={[
            ['Project', c.project_name || '—'], ['Unit', unit ? `${unit.code} · ${unit.type}${unit.area ? ` · ${unit.area}` : ''}` : c.unit_label || '—'],
            ['Token', `${inr(c.token_amount)} on ${date(c.token_date)}`], ['Booked on', date(c.created_at)],
            ['Source lead', lead ? <Link to={`/leads/${lead.id}`}>{lead.name || 'Open lead'} · {lead.source}</Link> : '—'],
          ]} />
        </Card>
        <Card title="Contact">
          <div className="col gap12">
            <div className="row wrap">
              <a className="btn btn-secondary btn-sm" href={telHref(c.mobile)}><Icon name="phone" size={16} />Call</a>
              <a className="btn btn-whatsapp btn-sm" href={waHref(c.mobile)} target="_blank" rel="noreferrer"><Icon name="whatsapp" size={16} />WhatsApp</a>
              {c.email && <a className="btn btn-secondary btn-sm" href={`mailto:${c.email}`}><Icon name="mail" size={16} />Email</a>}
            </div>
            <KV items={[['Mobile', c.mobile], ['Email', c.email || '—']]} />
          </div>
        </Card>
        {access.cancel && <Card title="Cancel booking" sub="Refund the token and release the unit"><Button variant="danger-outline" icon="x" onClick={onCancel}>Cancel booking</Button></Card>}
      </div>
      <Card title="Client details" actions={editable && <Button variant="primary" size="sm" loading={busy} onClick={save}>Save</Button>}>
        <div className="form-grid two">
          <SelectInput label="Client status" value={f.status} disabled={!editable} onChange={(e) => setF({ ...f, status: e.target.value })}
            options={data.statuses.filter((s) => s !== 'Cancelled' || cancelled)} hint="Statuses are managed in Settings → Status control" />
          <SelectInput label="Agreement" value={f.agreement_status} disabled={!editable} onChange={(e) => setF({ ...f, agreement_status: e.target.value })} options={['Pending', 'Sent for signing', 'Signed', 'Registered']} />
          <SelectInput label="Primary assignee" value={f.assignee_id} disabled={!editable || !access.assign} onChange={(e) => setF({ ...f, assignee_id: e.target.value })} options={people.map((e) => ({ value: String(e.id), label: `${e.name} · ${e.role}` }))} />
          <SelectInput label="Second assignee (CRM / accounts)" value={f.second_assignee_id} disabled={!editable || !access.assign} onChange={(e) => setF({ ...f, second_assignee_id: e.target.value })} placeholder="None" options={people.map((e) => ({ value: String(e.id), label: `${e.name} · ${e.role}` }))} />
          <TextInput label="Registry date" type="date" value={f.registry_date} disabled={!editable} onChange={(e) => setF({ ...f, registry_date: e.target.value })} />
          <TextInput label="Unit hold until" type="date" value={f.hold_until} disabled={!editable} onChange={(e) => setF({ ...f, hold_until: e.target.value })} />
          <TextInput label="Email" type="email" span="all" value={f.email} disabled={!editable} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </div>
        {!access.assign && editable && <div className="small muted mt8">Only Managers and above can change assignees.</div>}
        {err && <div className="mt8"><Banner tone="danger">{err}</Banner></div>}
      </Card>
    </div>
  );
}

function HistoryTab({ data, onDone }: { data: Detail; onDone: () => void }) {
  const toast = useToast(); const [text, setText] = useState(''); const [busy, setBusy] = useState(false);
  async function add() {
    if (!text.trim()) return;
    setBusy(true);
    try { await post(`/clients/${data.client.id}/note`, { text }); setText(''); toast.success('Note added'); onDone(); } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  }
  return (
    <div className="grid g21" style={{ alignItems: 'start' }}>
      <Card title="Activity timeline" sub="Calls, notes, visits, shares, payments and assignments">
        {data.access.edit && data.client.lead_id && (
          <div className="col mb8">
            <TextArea aria-label="Add a note" placeholder="Add a note about this client…" value={text} onChange={(e) => setText(e.target.value)} rows={2} />
            <div className="row" style={{ justifyContent: 'flex-end' }}><Button size="sm" variant="primary" loading={busy} disabled={!text.trim()} onClick={add}>Add note</Button></div>
          </div>
        )}
        {!data.activities.length ? <Empty icon="activity" title="No activity yet" /> : (
          <div className="timeline mt8">
            {data.activities.map((a) => (
              <div key={a.id} className="tl-item">
                <span className="tl-ico"><Icon name={ACT_ICON[a.type] || 'activity'} size={15} /></span>
                <div><div className="strong">{a.text}</div><div className="small muted">{a.by_name} · {dateTime(a.created_at)} · {ago(a.created_at)}</div></div>
              </div>
            ))}
          </div>
        )}
      </Card>
      <Card title="Status history" sub="Read-only — cannot be edited or deleted">
        {!data.history.length ? <Empty icon="statusUpdate" title="No status changes" /> : (
          <div className="list">
            {data.history.map((h) => (
              <div key={h.id} className="list-item" style={{ alignItems: 'flex-start' }}>
                <div className="grow">
                  <div className="row wrap gap4">{h.from_status && <Pill color={statusColor(h.from_status)}>{h.from_status}</Pill>}<Icon name="arrowRight" size={14} /><Pill color={statusColor(h.to_status)}>{h.to_status}</Pill></div>
                  <div className="small mt8">{h.reason}</div>
                  <div className="small muted">{h.by_name} · {dateTime(h.created_at)}{h.proof && <> · <a href={h.proof} target="_blank" rel="noreferrer">proof</a></>}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
