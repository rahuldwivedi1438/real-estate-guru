// Administration requests (PRD §6.9) + Reception appointment log (walk-in → lead).
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Page } from '../../layouts/Shell';
import {
  Banner, Button, Card, Chip, Empty, ErrorState, FileDrop, Loading, Modal, PageHeader, Person, Pill, SelectInput, TextArea, TextInput, useToast,
} from '../../components/ui';
import { post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useFetch } from '../../lib/hooks';
import { useMeta, statusColor } from '../../lib/meta';
import { inr, shortDate, time, todayStr } from '../../lib/format';
import { DecisionDialog, EmployeeSelect } from './people/shared';

export default function Requests() {
  const { user, can } = useAuth(); const toast = useToast();
  const [status, setStatus] = useState(can('requests', 'approve') ? 'Pending' : '');
  const { data, error, loading, reload } = useFetch<any>('/requests', { status });
  const [raise, setRaise] = useState(false);
  const [decide, setDecide] = useState<{ q: any; status: 'Approved' | 'Rejected' } | null>(null);
  const showLog = ['admin', 'director', 'hr', 'manager'].includes(user?.base || '');
  async function complete(q: any) { try { await post(`/requests/${q.id}/complete`); toast.success(`${q.code} completed`); reload(); } catch (e: any) { toast.error(e.message); } }
  return (
    <Page>
      <PageHeader title="Administration requests" crumbs={[{ label: user?.company?.name || 'Company' }, { label: 'Requests' }]} lede="Raised by staff; approved by Director or Manager"
        actions={can('requests', 'add') && <Button variant="primary" icon="plus" onClick={() => setRaise(true)} disabled={user?.readOnly}>Raise request</Button>} />
      <div className="row wrap" style={{ gap: 8 }}>
        {['Pending', 'Approved', 'Rejected', 'Completed'].map((s) => <Chip key={s} active={status === s} count={data?.counts?.[s] || 0} onClick={() => setStatus(s)}>{s}</Chip>)}
        <Chip active={!status} count={data?.counts?.All || 0} onClick={() => setStatus('')}>All</Chip>
      </div>
      <div className="table-wrap">
        {loading && !data ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : !data.items.length ? (
          <Empty icon="inbox" title={status === 'Pending' ? 'No pending requests' : 'No requests here'}>{can('requests', 'add') && <Button variant="primary" icon="plus" onClick={() => setRaise(true)}>Raise request</Button>}</Empty>
        ) : (
          <table className="tbl">
            <thead><tr><th>ID</th><th>Raised by</th><th>Category</th><th className="hide-mobile">Details</th><th className="right">Amount</th><th className="hide-mobile">Approver</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {data.items.map((q: any) => (
                <tr key={q.id}>
                  <td className="nowrap strong">{q.code}<div className="cell-sub">{shortDate(q.created_at)}</div></td>
                  <td><Person name={q.user_name} sub={q.role} src={q.photo} size={28} /></td>
                  <td>{q.category}</td>
                  <td className="hide-mobile" style={{ maxWidth: 280 }}>{q.description}{q.attachment && <> · <a href={q.attachment} target="_blank" rel="noreferrer">attachment</a></>}{q.remark && <div className="cell-sub">“{q.remark}”</div>}</td>
                  <td className="right num">{q.amount ? inr(q.amount) : '—'}</td>
                  <td className="hide-mobile">{q.approver}</td>
                  <td><Pill color={statusColor(q.status)}>{q.status}</Pill></td>
                  <td className="actions">
                    {user?.readOnly ? '—' : q.canDecide ? (
                      <div className="row gap4"><Button size="sm" variant="success" onClick={() => setDecide({ q, status: 'Approved' })}>Approve</Button><Button size="sm" variant="danger-outline" onClick={() => setDecide({ q, status: 'Rejected' })}>Reject</Button></div>
                    ) : (q.canComplete || (q.status === 'Approved' && user?.base === 'hr')) ? <Button size="sm" onClick={() => complete(q)}>Mark completed</Button> : <span className="muted small">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {showLog && <AppointmentLog />}
      <RaiseModal open={raise} onClose={() => setRaise(false)} onDone={() => { setStatus(''); reload(); }} />
      {decide && <DecisionDialog open onClose={() => setDecide(null)} status={decide.status}
        title={`${decide.status === 'Approved' ? 'Approve' : 'Reject'} ${decide.q.code}?`}
        onSubmit={async (remark) => { await post(`/requests/${decide.q.id}/decide`, { status: decide.status, remark }); toast.success(`${decide.q.code} ${decide.status.toLowerCase()}`); reload(); }} />}
    </Page>
  );
}

function RaiseModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { meta } = useMeta(); const toast = useToast();
  const [f, setF] = useState({ category: '', description: '', amount: '', attachment: '' }); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (open) { setF({ category: meta?.settings.requestCategories?.[0] || '', description: '', amount: '', attachment: '' }); setErr(null); } }, [open, meta]);
  async function save() {
    setBusy(true); setErr(null);
    try { const r = await post('/requests', f); toast.success(`${r.code} sent for approval`); onDone(); onClose(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title="Raise a request" sub="Stationery, petty cash, visitor pass, IT issue…" size="md"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="send" loading={busy} onClick={save}>Submit request</Button></>}>
      <div className="form-grid two">
        <SelectInput label="Category" required value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} options={meta?.settings.requestCategories || []} />
        <TextInput label="Amount (₹)" type="number" min={0} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} hint="If money is involved" />
        <TextArea label="Details" required span="all" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="What do you need and why?" />
        <div className="spanall"><FileDrop label="Attachment (optional)" value={f.attachment || null} onUploaded={(u) => setF({ ...f, attachment: u || '' })} /></div>
      </div>
      {err && <Banner tone="danger">{err}</Banner>}
    </Modal>
  );
}

function AppointmentLog() {
  const toast = useToast(); const nav = useNavigate(); const { user } = useAuth();
  const [date, setDate] = useState(todayStr());
  const { data, error, reload } = useFetch<any>('/requests/appointments', { date });
  const [log, setLog] = useState(false);
  async function out(a: any) { try { await post(`/requests/appointments/${a.id}/out`); toast.success(`${a.visitor_name} marked out`); reload(); } catch (e: any) { toast.error(e.message); } }
  async function lead(a: any) {
    try { const r = await post(`/requests/appointments/${a.id}/lead`); toast.success(r.message || (r.existing ? 'Linked to existing lead' : 'Lead created from walk-in')); reload(); if (!r.existing) nav(`/leads/${r.lead_id}`); }
    catch (e: any) { toast.error(e.message); }
  }
  return (
    <Card title={`Reception appointment log · ${date === todayStr() ? 'today' : shortDate(date)}`}
      actions={<><input className="input" type="date" max={todayStr()} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} style={{ width: 160 }} aria-label="Date" />
        <Button variant="primary" size="sm" icon="visitor" onClick={() => setLog(true)} disabled={user?.readOnly}>Log visitor</Button></>}>
      {error ? <ErrorState message={error} onRetry={reload} /> : !data ? <Loading /> : !data.items.length ? <Empty icon="visitor" title="No visitors logged" /> : (
        <div className="table-wrap inner">
          <table className="tbl">
            <thead><tr><th>Visitor</th><th className="hide-mobile">Mobile</th><th>Purpose</th><th className="hide-mobile">Project</th><th className="hide-mobile">Met with</th><th>In</th><th>Out</th><th></th></tr></thead>
            <tbody>
              {data.items.map((a: any) => (
                <tr key={a.id}>
                  <td className="strong">{a.visitor_name}</td><td className="hide-mobile nowrap">{a.mobile || '—'}</td><td>{a.purpose || '—'}</td>
                  <td className="hide-mobile">{a.project || '—'}</td><td className="hide-mobile">{a.met_with_name || '—'}</td>
                  <td className="nowrap">{time(a.in_time)}</td>
                  <td className="nowrap">{a.out_time ? time(a.out_time) : user?.readOnly ? '—' : <Button size="sm" variant="ghost" onClick={() => out(a)}>Mark out</Button>}</td>
                  <td className="actions">{a.lead_id ? <Link to={`/leads/${a.lead_id}`} className="small">Lead · {a.lead_name || `#${a.lead_id}`}</Link>
                    : data.canCreateLead && !user?.readOnly ? <Button size="sm" icon="plus" onClick={() => lead(a)} disabled={!a.mobile} title={a.mobile ? undefined : 'Add a mobile number to create a lead'}>Create lead</Button> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <LogVisitor open={log} onClose={() => setLog(false)} onDone={() => { setDate(todayStr()); reload(); }} />
    </Card>
  );
}

function LogVisitor({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { meta } = useMeta(); const toast = useToast();
  const now = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const [f, setF] = useState({ visitor_name: '', mobile: '', purpose: 'Walk-in enquiry', project_id: '', met_with: '', in_time: now() });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (open) { setF({ visitor_name: '', mobile: '', purpose: 'Walk-in enquiry', project_id: '', met_with: '', in_time: now() }); setErr(null); } }, [open]);
  async function save() {
    setBusy(true); setErr(null);
    try { await post('/requests/appointments', f); toast.success('Visitor logged'); onDone(); onClose(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title="Log a visitor" size="md"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="check" loading={busy} onClick={save}>Save</Button></>}>
      <div className="form-grid two">
        <TextInput label="Visitor name" required value={f.visitor_name} onChange={(e) => setF({ ...f, visitor_name: e.target.value })} />
        <TextInput label="Mobile" type="tel" value={f.mobile} onChange={(e) => setF({ ...f, mobile: e.target.value })} placeholder="+91" hint="Needed to create a lead" />
        <SelectInput label="Purpose" value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} options={['Walk-in enquiry', 'Site visit', 'Agreement signing', 'Payment', 'Meeting', 'Other']} />
        <SelectInput label="Project" value={f.project_id} onChange={(e) => setF({ ...f, project_id: e.target.value })} placeholder="—" options={(meta?.projects || []).map((p) => ({ value: p.id, label: p.name }))} />
        <EmployeeSelect label="Met with" value={f.met_with} onChange={(v) => setF({ ...f, met_with: v })} placeholder="—" />
        <TextInput label="In time" type="time" value={f.in_time} onChange={(e) => setF({ ...f, in_time: e.target.value })} />
      </div>
      {err && <Banner tone="danger">{err}</Banner>}
    </Modal>
  );
}
