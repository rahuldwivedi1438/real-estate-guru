// Leave (PRD §6.7): apply, balances, approvals by reporting manager (Admin/Director override), holiday calendar, policy.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Page } from '../../layouts/Shell';
import {
  Banner, Button, Card, Checkbox, Chip, Empty, ErrorState, FileDrop, Kpi, Loading, Modal, PageHeader, Person, Pill, Segmented, SelectInput, TextArea, TextInput, useToast,
} from '../../components/ui';
import { post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useFetch } from '../../lib/hooks';
import { useMeta, statusColor } from '../../lib/meta';
import { date, todayStr } from '../../lib/format';
import { DecisionDialog, dayRange } from './people/shared';

export default function Leave() {
  const { user, can } = useAuth();
  const full = ['admin', 'director', 'hr'].includes(user?.base || '');
  const views = [...(user?.base !== 'admin' && user?.base !== 'director' ? [{ value: 'mine', label: 'My leave' }] : []), ...(user?.base !== 'executive' ? [{ value: full ? 'all' : 'team', label: full ? 'Company' : 'My team' }] : [])];
  const [view, setView] = useState(views.find((v) => v.value !== 'mine')?.value || 'mine');
  const [status, setStatus] = useState(view === 'mine' ? '' : 'Pending');
  const { data, error, loading, reload } = useFetch<any>('/leave', { view, status });
  const bal = useFetch<any>(data?.canApply ? '/leave/balances' : null);
  const [apply, setApply] = useState(false); const [hol, setHol] = useState(false);
  const [decide, setDecide] = useState<{ l: any; status: 'Approved' | 'Rejected' } | null>(null);
  const toast = useToast();

  async function cancel(id: number) { try { await post(`/leave/${id}/cancel`); toast.success('Request cancelled'); reload(); bal.reload(); } catch (e: any) { toast.error(e.message); } }

  return (
    <Page>
      <PageHeader title="Leave" crumbs={[{ label: user?.company?.name || 'Company' }, { label: 'Leave' }]}
        lede="Requests go to the reporting manager; Admin and Director can override any decision"
        actions={<>
          <Button icon="calendar" onClick={() => setHol(true)}>Holiday calendar</Button>
          {data?.canApply && can('leave', 'add') && <Button variant="primary" icon="plus" onClick={() => setApply(true)} disabled={user?.readOnly}>Apply for leave</Button>}
        </>} />

      {data?.canApply && bal.data && (
        <div className="grid g4">
          {bal.data.balances.map((b: any) => <Kpi key={b.type} label={b.type} value={b.left === null ? '—' : b.left} hint={b.quota ? `of ${b.quota} left${b.pending ? ` · ${b.pending} pending` : ''}` : `${b.used} used · no quota`} icon="calendar" />)}
        </div>
      )}

      <div className="row wrap between" style={{ gap: 8 }}>
        <div className="row wrap" style={{ gap: 8 }}>
          {['Pending', 'Approved', 'Rejected'].map((s) => <Chip key={s} active={status === s} count={data?.counts?.[s] || 0} onClick={() => setStatus(s)}>{s}</Chip>)}
          <Chip active={status === ''} count={data?.counts?.All || 0} onClick={() => setStatus('')}>All</Chip>
        </div>
        {views.length > 1 && <Segmented value={view} onChange={(v) => { setView(v); setStatus(v === 'mine' ? '' : 'Pending'); }} options={views} label="View" />}
      </div>

      <div className="table-wrap">
        {loading && !data ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : !data.items.length ? (
          <Empty icon="calendar" title={status === 'Pending' ? 'No pending requests' : 'No leave requests'}>{view === 'mine' && data.canApply && <Button variant="primary" icon="plus" onClick={() => setApply(true)}>Apply for leave</Button>}</Empty>
        ) : (
          <table className="tbl">
            <thead><tr>{view !== 'mine' && <th>Employee</th>}<th>Type</th><th>Dates</th><th className="hide-mobile">Reason</th><th className="hide-mobile">Approver</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {data.items.map((l: any) => (
                <tr key={l.id}>
                  {view !== 'mine' && <td><Person name={l.user_name} sub={l.role} src={l.photo} to={`/employees/${l.user_id}`} /></td>}
                  <td>{l.type}</td>
                  <td className="nowrap">{dayRange(l.from_date, l.to_date, l.half_day)}<div className="cell-sub">{l.days} day{l.days === 1 ? '' : 's'}</div></td>
                  <td className="hide-mobile" style={{ maxWidth: 260 }}>{l.reason}{l.attachment && <> · <a href={l.attachment} target="_blank" rel="noreferrer">attachment</a></>}</td>
                  <td className="hide-mobile">{l.decided_by_name || (l.approver_name ? `${l.approver_name}${l.approver_role ? ` (${l.approver_role})` : ''}` : 'Admin / Director')}{l.remark && <div className="cell-sub">“{l.remark}”</div>}</td>
                  <td><Pill color={statusColor(l.status)}>{l.status}</Pill></td>
                  <td className="actions">
                    {l.canDecide && !user?.readOnly ? (
                      <div className="row gap4">
                        <Button size="sm" variant="success" onClick={() => setDecide({ l, status: 'Approved' })}>Approve</Button>
                        <Button size="sm" variant="danger-outline" onClick={() => setDecide({ l, status: 'Rejected' })}>Reject</Button>
                      </div>
                    ) : l.user_id === user?.id && l.status === 'Pending' ? <Button size="sm" variant="ghost" onClick={() => cancel(l.id)}>Cancel</Button>
                      : ['admin', 'director'].includes(user?.base || '') && l.status !== 'Pending' && !user?.readOnly
                        ? <Button size="sm" variant="ghost" onClick={() => setDecide({ l, status: l.status === 'Approved' ? 'Rejected' : 'Approved' })}>Override</Button> : <span className="muted small">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {data?.policy && (
        <Card title="Leave policy" sub={`Calendar year ${new Date().getFullYear()}`} actions={can('settings', 'edit') ? <Link to="/settings" className="btn btn-ghost btn-sm">Edit policy</Link> : undefined}>
          <div className="table-wrap inner">
            <table className="tbl"><thead><tr><th>Leave type</th><th>Yearly quota</th>{data.view !== 'mine' && <th>Used (company)</th>}</tr></thead>
              <tbody>{data.policy.map((p: any) => <tr key={p.name}><td>{p.name}</td><td>{p.quota || 'No limit'}</td>{data.view !== 'mine' && <td>{p.usedCompany}</td>}</tr>)}</tbody></table>
          </div>
        </Card>
      )}

      <ApplyModal open={apply} onClose={() => setApply(false)} balances={bal.data?.balances || []} approver={bal.data?.approver} onDone={() => { reload(); bal.reload(); setView('mine'); setStatus(''); }} />
      <HolidayModal open={hol} onClose={() => setHol(false)} />
      {decide && (
        <DecisionDialog open onClose={() => setDecide(null)} status={decide.status}
          title={`${decide.status === 'Approved' ? 'Approve' : 'Reject'} ${decide.l.user_name}’s ${decide.l.type.toLowerCase()}?`}
          onSubmit={async (remark) => { await post(`/leave/${decide.l.id}/decide`, { status: decide.status, remark }); toast.success(`Leave ${decide.status.toLowerCase()}`); reload(); }} />
      )}
    </Page>
  );
}

function ApplyModal({ open, onClose, onDone, balances, approver }: { open: boolean; onClose: () => void; onDone: () => void; balances: any[]; approver?: { name: string; role: string } | null }) {
  const { meta } = useMeta(); const toast = useToast();
  const [f, setF] = useState({ type: '', from_date: todayStr(), to_date: todayStr(), half_day: false, reason: '', attachment: '' });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (open) { setF({ type: meta?.settings.leaveTypes?.[0]?.name || '', from_date: todayStr(), to_date: todayStr(), half_day: false, reason: '', attachment: '' }); setErr(null); } }, [open, meta]);
  const b = balances.find((x) => x.type === f.type);
  async function save() {
    setBusy(true); setErr(null);
    try { const r = await post('/leave', { ...f, to_date: f.half_day ? f.from_date : f.to_date }); toast.success(`Leave request sent · ${r.days} day${r.days === 1 ? '' : 's'}`); onDone(); onClose(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title="Apply for leave" size="md"
      footLeft={approver ? `Goes to ${approver.name} (${approver.role}) for approval` : 'Goes to Admin / Director for approval'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="send" loading={busy} onClick={save}>Submit request</Button></>}>
      <div className="form-grid two">
        <SelectInput label="Leave type" required value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} options={(meta?.settings.leaveTypes || []).map((t) => t.name)}
          hint={b ? (b.left === null ? 'No yearly limit' : `${b.left} day${b.left === 1 ? '' : 's'} left this year`) : undefined} />
        <div className="field"><span>Duration</span><div style={{ height: 40, display: 'flex', alignItems: 'center' }}><Checkbox label="Half day" checked={f.half_day} onChange={(v) => setF({ ...f, half_day: v })} /></div></div>
        <TextInput label={f.half_day ? 'Date' : 'From'} required type="date" value={f.from_date} onChange={(e) => setF({ ...f, from_date: e.target.value, to_date: e.target.value > f.to_date ? e.target.value : f.to_date })} />
        {!f.half_day && <TextInput label="To" required type="date" min={f.from_date} value={f.to_date} onChange={(e) => setF({ ...f, to_date: e.target.value })} hint="Week-offs and holidays aren’t counted" />}
        <TextArea label="Reason" required span="all" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Family function, medical, travel…" />
        <div className="spanall"><FileDrop label="Attachment (optional)" hint="Medical certificate etc. · PNG, JPG or PDF" value={f.attachment || null} onUploaded={(u) => setF({ ...f, attachment: u || '' })} /></div>
      </div>
      {err && <Banner tone="danger">{err}</Banner>}
    </Modal>
  );
}

function HolidayModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data } = useFetch<any>(open ? '/leave/holidays' : null);
  const t = todayStr();
  return (
    <Modal open={open} onClose={onClose} title="Holiday calendar" sub={data ? `Weekly off: ${data.weekOffs.join(', ') || 'none'}` : undefined} size="sm">
      {!data ? <Loading /> : !data.holidays.length ? <Empty icon="calendar" title="No holidays configured" /> : (
        <div className="list">{data.holidays.map((h: any) => (
          <div key={h.date} className="list-item" style={{ opacity: h.date < t ? 0.55 : 1 }}>
            <span className="kpi-icon"><b style={{ fontSize: 13 }}>{Number(h.date.slice(8))}</b></span>
            <span className="grow"><b>{h.name}</b><div className="small muted">{date(h.date)}</div></span>
            {h.date >= t && <Pill color="sky">Upcoming</Pill>}
          </div>))}</div>
      )}
    </Modal>
  );
}
