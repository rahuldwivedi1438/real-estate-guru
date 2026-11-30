// Employee details (PRD §6.3): profile, attendance, leave, performance, leads, clients, expenses, activity, devices.
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Page } from '../../layouts/Shell';
import {
  Avatar, Banner, Button, Card, Empty, ErrorState, KV, Kpi, Loading, PageHeader, Pagination, Pill, Tabs, useToast,
} from '../../components/ui';
import { BarChart, HBars } from '../../components/charts';
import { post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useFetch } from '../../lib/hooks';
import { useMeta, statusColor } from '../../lib/meta';
import { ago, date, dateTime, followUp, inr, inrShort, num, time } from '../../lib/format';
import { DeactivateModal, EmployeeModal } from './people/EmployeeForms';
import { AttendanceSummary, MonthCalendar, dayRange, monthLabel, thisMonth } from './people/shared';
import { useImpersonate } from './Employees';

type Tab = 'overview' | 'attendance' | 'leave' | 'performance' | 'leads' | 'clients' | 'expenses' | 'activity';

export default function EmployeeDetail() {
  const { id } = useParams(); const nav = useNavigate(); const toast = useToast();
  const { user, can } = useAuth(); const { meta } = useMeta();
  const impersonate = useImpersonate();
  const { data, error, loading, reload } = useFetch<any>(`/employees/${id}`, undefined, [id]);
  const [tab, setTab] = useState<Tab>('overview');
  const [edit, setEdit] = useState(false); const [deact, setDeact] = useState<'deactivate' | 'delete' | null>(null);
  if (loading && !data) return <Page><Loading /></Page>;
  if (error) return <Page><ErrorState message={error} onRetry={reload} /></Page>;
  const e = data.employee; const k = data.kpi;
  const canImp = (user?.base === 'admin' || (user?.base === 'director' && meta?.settings.security?.directorImpersonation)) && e.id !== user?.id && e.base !== 'admin' && e.status === 'Active' && !user?.impersonator;
  const t = data.today;
  const todayTxt = t ? `${t.late && t.type === 'Present' ? 'Late' : t.type}${t.check_in ? ` · ${time(t.check_in)}` : ''}` : ['admin', 'director'].includes(e.base) ? 'Exempt from attendance' : 'Not marked today';
  const isSales = ['executive', 'tl', 'manager'].includes(e.base);
  const pct = e.monthly_target ? Math.round((k.sales / e.monthly_target) * 100) : null;

  async function activate() { try { await post(`/employees/${e.id}/activate`); toast.success('Reactivated'); reload(); } catch (err: any) { toast.error(err.message); } }

  return (
    <Page>
      <PageHeader title="Employee details" crumbs={[{ label: 'Employees', to: '/employees' }, { label: e.name }]} />
      <Card>
        <div className="row wrap between gap16">
          <div className="row gap16">
            <Avatar name={e.name} src={e.photo} size={64} />
            <div className="col gap4">
              <div className="row wrap" style={{ gap: 8 }}>
                <h2 style={{ fontSize: 22, fontWeight: 800 }}>{e.name}</h2>
                <Pill color="purple" dot={false}>{e.role}</Pill>
                {e.status !== 'Active' && <Pill color="gray">{e.status}</Pill>}
                {e.status === 'Active' && <Pill color={t ? statusColor(t.late && t.type === 'Present' ? 'Due' : t.type) : 'gray'}>{todayTxt}</Pill>}
              </div>
              <div className="small slate">{e.emp_code} · {e.manager_name ? <>reports to <b>{e.manager_name}</b>{e.manager_role ? ` (${e.manager_role})` : ''}</> : 'Top of the reporting chain'}</div>
            </div>
          </div>
          <div className="toolbar">
            {canImp && <Button variant="primary" icon="swap" onClick={() => impersonate(e.id, e.name)}>Log in as {e.name.split(' ')[0]}</Button>}
            {can('employees', 'edit') && e.id !== user?.id && (e.status === 'Active'
              ? <Button variant="danger-outline" icon="lock" onClick={() => setDeact('deactivate')} disabled={user?.readOnly}>Deactivate</Button>
              : <Button icon="refresh" onClick={activate} disabled={user?.readOnly}>Reactivate</Button>)}
            {can('employees', 'edit') && <Button icon="edit" onClick={() => setEdit(true)} disabled={user?.readOnly}>Edit</Button>}
            {can('employees', 'delete') && e.id !== user?.id && <Button variant="ghost" icon="trash" onClick={() => setDeact('delete')} disabled={user?.readOnly}>Delete</Button>}
          </div>
        </div>
      </Card>

      <div className="grid g4">
        <Kpi label="Assigned leads" value={num(k.leads)} hint={`${num(k.followupsDue)} follow-ups due`} icon="target" />
        <Kpi label="Calls this month" value={num(k.calls)} hint={`Avg ${Math.round(k.calls / Math.max(1, new Date().getDate()))} / day`} icon="phone" />
        <Kpi label="Site visits" value={num(k.visits)} hint="This month" icon="pin" tone="orange" />
        <Kpi label="Sales closed" value={num(k.sales)} hint={e.monthly_target ? `Target ${e.monthly_target} · ${pct}%` : 'This month'} icon="rupee" tone="green" />
      </div>

      <Tabs value={tab} onChange={setTab} options={[
        { value: 'overview', label: 'Overview' }, { value: 'attendance', label: 'Attendance' }, { value: 'leave', label: 'Leave' },
        ...(isSales ? [{ value: 'performance' as Tab, label: 'Performance' }, { value: 'leads' as Tab, label: 'Assigned leads' }, { value: 'clients' as Tab, label: 'Assigned clients' }] : []),
        { value: 'expenses', label: 'Expenses' }, { value: 'activity', label: 'Activity log' },
      ]} />

      {tab === 'overview' && <Overview data={data} onTab={setTab} isSales={isSales} canDevices={['admin', 'director'].includes(user?.base || '')} />}
      {tab === 'attendance' && <AttendanceTab id={e.id} />}
      {tab === 'leave' && <LeaveTab id={e.id} self={e.id === user?.id} />}
      {tab === 'performance' && <PerformanceTab id={e.id} />}
      {tab === 'leads' && <LeadsTab id={e.id} />}
      {tab === 'clients' && <ClientsTab id={e.id} />}
      {tab === 'expenses' && <ExpensesTab id={e.id} />}
      {tab === 'activity' && <ActivityTab id={e.id} />}

      <EmployeeModal open={edit} onClose={() => setEdit(false)} employee={e} onSaved={() => reload()} />
      <DeactivateModal open={!!deact} mode={deact || 'deactivate'} onClose={() => setDeact(null)} employee={e} onDone={() => (deact === 'delete' ? nav('/employees') : reload())} />
    </Page>
  );
}

function Overview({ data, onTab, isSales, canDevices }: { data: any; onTab: (t: Tab) => void; isSales: boolean; canDevices: boolean }) {
  const e = data.employee;
  const leads = useFetch<any>(isSales ? `/employees/${e.id}/leads` : null, { pageSize: 25 });
  const att = useFetch<any>(`/attendance/user/${e.id}`, { month: thisMonth() });
  return (
    <div className="grid g21">
      <div className="col gap16">
        <Card title="Personal & joining details">
          <KV items={[
            ['Mobile (login)', e.mobile], ['WhatsApp', e.whatsapp && e.whatsapp !== e.mobile ? e.whatsapp : 'Same as mobile'], ['Email', e.email || '—'],
            ['Date of birth', e.dob ? date(e.dob) : '—'], ['Address', e.address || '—'], ['Joining date', date(e.joining_date)],
            ['ID proof', e.id_proof_type ? <>{e.id_proof_type} {e.id_proof_no || ''} {e.id_proof_file && <a href={e.id_proof_file} target="_blank" rel="noreferrer">· view</a>}</> : '—'],
            ['Emergency contact', e.emergency_name ? `${e.emergency_name}${e.emergency_relation ? ` (${e.emergency_relation.toLowerCase()})` : ''} · ${e.emergency_mobile || ''}` : '—'],
            ['Bank (reimbursement)', e.bank_name ? `${e.bank_name} · ${e.bank_account || ''} · ${e.bank_ifsc || ''}` : '—'],
            ['Monthly target', e.monthly_target ? `${e.monthly_target} units` : '—'],
          ]} />
        </Card>
        {isSales && (
          <Card title="Assigned leads" actions={<Button size="sm" variant="ghost" onClick={() => onTab('leads')}>View all {num(leads.data?.total || 0)}</Button>}>
            {!leads.data ? <Loading /> : !leads.data.items.length ? <Empty icon="target" title="No leads assigned" /> : (
              <div className="table-wrap inner"><table className="tbl"><thead><tr><th>Lead</th><th>Project</th><th>Status</th><th>Next follow-up</th></tr></thead>
                <tbody>{leads.data.items.slice(0, 5).map((l: any) => (
                  <tr key={l.id}><td><Link to={`/leads/${l.id}`} className="cell-main">{l.name || '—'}</Link><div className="cell-sub">{l.mobile}</div></td>
                    <td>{l.projects || '—'}</td><td><Pill color={statusColor(l.status)}>{l.status}</Pill></td><td className="nowrap">{followUp(l.next_followup)}</td></tr>))}
                </tbody></table></div>
            )}
          </Card>
        )}
      </div>
      <div className="col gap16">
        <Card title={`Attendance · ${monthLabel(thisMonth())}`} actions={<Button size="sm" variant="ghost" onClick={() => onTab('attendance')}>Details</Button>}>
          {!att.data ? <Loading /> : <div className="col gap12"><MonthCalendar compact month={att.data.month} rows={att.data.rows} holidays={att.data.holidays} weekOffs={att.data.weekOffs} /><AttendanceSummary s={att.data.summary} /></div>}
        </Card>
        {data.reports.length > 0 && (
          <Card title={`Direct reports · ${data.reports.length}`}>
            <div className="list">{data.reports.map((r: any) => <Link key={r.id} to={`/employees/${r.id}`} className="list-item" style={{ color: 'inherit' }}><Avatar name={r.name} size={28} /><span className="grow"><b>{r.name}</b><div className="small muted">{r.role}</div></span></Link>)}</div>
          </Card>
        )}
        {canDevices && <Devices id={e.id} />}
      </div>
    </div>
  );
}

function Devices({ id }: { id: number }) {
  const toast = useToast();
  const { data, reload } = useFetch<any[]>(`/auth/sessions/user/${id}`);
  async function revoke(sid: string) { try { await post(`/auth/sessions/${sid}/revoke`); toast.success('Device logged out'); reload(); } catch (e: any) { toast.error(e.message); } }
  return (
    <Card title="Active devices" sub="Force logout any session">
      {!data ? <Loading /> : !data.length ? <div className="muted small">No active sessions</div> : (
        <div className="list">{data.map((s) => (
          <div key={s.id} className="list-item">
            <span className="grow"><b className="small">{device(s.user_agent)}</b><div className="small muted">Last active {ago(new Date(s.last_seen).toISOString().replace('T', ' ').slice(0, 19))}{s.ip ? ` · ${s.ip}` : ''}</div></span>
            <Button size="sm" variant="danger-outline" onClick={() => revoke(s.id)}>Log out</Button>
          </div>))}
        </div>
      )}
    </Card>
  );
}
function device(ua = '') {
  const b = /Edg/.test(ua) ? 'Edge' : /Chrome/.test(ua) ? 'Chrome' : /Firefox/.test(ua) ? 'Firefox' : /Safari/.test(ua) ? 'Safari' : /curl/.test(ua) ? 'API client' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  return `${b}${os ? ` on ${os}` : ''}`;
}

function AttendanceTab({ id }: { id: number }) {
  const [month, setMonth] = useState(thisMonth());
  const { data, error, reload } = useFetch<any>(`/attendance/user/${id}`, { month });
  if (error) return <ErrorState message={error} onRetry={reload} />;
  return (
    <div className="grid g21">
      <Card title="Monthly calendar">{!data ? <Loading /> : <MonthCalendar month={month} onMonth={setMonth} rows={data.rows} holidays={data.holidays} weekOffs={data.weekOffs} />}</Card>
      <Card title="Summary" sub={data?.policy ? `Shift ${data.policy.shiftStart}–${data.policy.shiftEnd} · ${[data.policy.geo && 'GPS', data.policy.selfie && 'selfie'].filter(Boolean).join(' + ') || 'no verification'}` : undefined}>
        {data && <div className="col gap12"><AttendanceSummary s={data.summary} />
          <div className="list">{[...data.rows].reverse().slice(0, 10).map((r: any) => (
            <div key={r.date} className="list-item small"><span className="grow"><b>{date(r.date)}</b><div className="muted">{r.check_in ? `${time(r.check_in)} – ${r.check_out ? time(r.check_out) : '…'}` : '—'}{r.location ? ` · ${r.location}` : ''}</div></span>
              <Pill color={statusColor(r.late && r.type === 'Present' ? 'Due' : r.type)}>{r.late && r.type === 'Present' ? 'Late' : r.type}</Pill></div>))}</div></div>}
      </Card>
    </div>
  );
}

function LeaveTab({ id, self }: { id: number; self: boolean }) {
  const { user } = useAuth();
  const view = self ? 'mine' : ['admin', 'director', 'hr'].includes(user?.base || '') ? 'all' : 'team';
  const list = useFetch<any>('/leave', { view, user_id: self ? undefined : id });
  const bal = useFetch<any>('/leave/balances', { user_id: id });
  return (
    <div className="col gap16">
      {bal.data && <div className="grid g4">{bal.data.balances.map((b: any) => <Kpi key={b.type} label={b.type} value={b.left === null ? '—' : b.left} hint={b.quota ? `of ${b.quota} left · ${b.used} used${b.pending ? ` · ${b.pending} pending` : ''}` : `${b.used} used · no quota`} icon="calendar" />)}</div>}
      <div className="table-wrap">
        {!list.data ? <Loading /> : !list.data.items.length ? <Empty icon="calendar" title="No leave requests" /> : (
          <table className="tbl"><thead><tr><th>Type</th><th>Dates</th><th>Reason</th><th>Status</th><th>Decided by</th></tr></thead>
            <tbody>{list.data.items.map((l: any) => <tr key={l.id}><td>{l.type}</td><td className="nowrap">{dayRange(l.from_date, l.to_date, l.half_day)} · {l.days} d</td><td>{l.reason}</td><td><Pill color={statusColor(l.status)}>{l.status}</Pill></td><td>{l.decided_by_name || '—'}{l.remark && <div className="cell-sub">{l.remark}</div>}</td></tr>)}</tbody></table>
        )}
      </div>
    </div>
  );
}

function PerformanceTab({ id }: { id: number }) {
  const { data } = useFetch<any>(`/employees/${id}/performance`);
  if (!data) return <Loading />;
  const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const lbl = (m: string) => M[Number(m.slice(5)) - 1];
  return (
    <div className="grid g2">
      <Card title="Sales vs target" sub={data.target ? `Monthly target ${data.target} units` : 'No target set'}>
        <BarChart data={data.months.map((m: any) => ({ label: lbl(m.month), value: m.conversions, color: data.target && m.conversions >= data.target ? '#16A34A' : '#6A3BF0' }))} />
      </Card>
      <Card title="Calls logged"><BarChart color="#2448F0" data={data.months.map((m: any) => ({ label: lbl(m.month), value: m.calls }))} /></Card>
      <Card title="Site visits done"><BarChart color="#D97706" data={data.months.map((m: any) => ({ label: lbl(m.month), value: m.visits }))} /></Card>
      <Card title="Lead pipeline">
        <HBars data={data.byStatus.map((s: any) => ({ label: s.status, value: s.n }))} />
        <div className="small muted mt16">Booked value (6 months): <b>{inrShort(data.months.reduce((a: number, m: any) => a + m.value, 0))}</b></div>
      </Card>
    </div>
  );
}

function LeadsTab({ id }: { id: number }) {
  const [page, setPage] = useState(1);
  const { data } = useFetch<any>(`/employees/${id}/leads`, { page });
  return (
    <div className="table-wrap">
      {!data ? <Loading /> : !data.items.length ? <Empty icon="target" title="No leads assigned" /> : (<>
        <table className="tbl"><thead><tr><th>Lead</th><th>Project</th><th>Status</th><th>Priority</th><th>Next follow-up</th></tr></thead>
          <tbody>{data.items.map((l: any) => <tr key={l.id}><td><Link to={`/leads/${l.id}`} className="cell-main">{l.name || '—'}</Link><div className="cell-sub">{l.mobile}</div></td><td>{l.projects || '—'}</td><td><Pill color={statusColor(l.status)}>{l.status}</Pill></td><td><Pill color={statusColor(l.priority)}>{l.priority}</Pill></td><td className="nowrap">{followUp(l.next_followup)}</td></tr>)}</tbody></table>
        <Pagination page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
      </>)}
    </div>
  );
}

function ClientsTab({ id }: { id: number }) {
  const { data } = useFetch<any[]>(`/employees/${id}/clients`);
  return (
    <div className="table-wrap">
      {!data ? <Loading /> : !data.length ? <Empty icon="usercheck" title="No clients assigned" /> : (
        <table className="tbl"><thead><tr><th>Client</th><th>Project · unit</th><th>Deal value</th><th>Status</th><th>Role</th></tr></thead>
          <tbody>{data.map((c) => <tr key={c.id}><td><Link to={`/clients/${c.id}`} className="cell-main">{c.name}</Link><div className="cell-sub">{c.mobile}</div></td><td>{c.project || '—'}<div className="cell-sub">{c.unit_label}</div></td><td className="num">{inr(c.deal_value)}</td><td><Pill color={statusColor(c.status)}>{c.status}</Pill></td><td>{c.is_second ? 'Second assignee' : 'Primary'}</td></tr>)}</tbody></table>
      )}
    </div>
  );
}

function ExpensesTab({ id }: { id: number }) {
  const { user } = useAuth();
  const { data } = useFetch<any>('/expenses', { tab: id === user?.id ? 'mine' : 'all', user_id: id, pageSize: 100 });
  return (
    <div className="table-wrap">
      {!data ? <Loading /> : !data.items.length ? <Empty icon="receipt" title="No expenses" /> : (
        <table className="tbl"><thead><tr><th>Date</th><th>Type</th><th>Description</th><th className="right">Amount</th><th>Status</th></tr></thead>
          <tbody>{data.items.map((x: any) => <tr key={x.id}><td className="nowrap">{date(x.date)}</td><td>{x.category}</td><td>{x.description}</td><td className="right num">{inr(x.amount)}</td><td><Pill color={statusColor(x.status)}>{x.status}</Pill></td></tr>)}</tbody></table>
      )}
    </div>
  );
}

const ACTION_LABEL: Record<string, string> = { login: 'Logged in', logout: 'Logged out', create: 'Created', update: 'Updated', delete: 'Deleted', deactivate: 'Deactivated', activate: 'Reactivated', check_in: 'Checked in', check_out: 'Checked out', mark_attendance: 'Marked attendance', apply_leave: 'Applied for leave', export: 'Exported', impersonate_start: 'Started viewing as', impersonate_end: 'Stopped viewing as' };
function ActivityTab({ id }: { id: number }) {
  const { data } = useFetch<any[]>(`/employees/${id}/activity`);
  if (!data) return <Loading />;
  return (
    <Card>
      {!data.length ? <Empty icon="activity" title="No activity yet" /> : (
        <div className="timeline">{data.map((a) => (
          <div key={a.id} className="tl-item">
            <span className="tl-ico"><span style={{ fontSize: 11, fontWeight: 700 }}>{(ACTION_LABEL[a.action] || a.action)[0]}</span></span>
            <div><b>{a.actor_name}</b> {(ACTION_LABEL[a.action] || a.action.replace(/_/g, ' ')).toLowerCase()} {a.entity && a.entity !== 'session' ? <span className="muted">{a.entity.replace(/_/g, ' ')}{a.entity_id ? ` #${a.entity_id}` : ''}</span> : null}
              {a.impersonator_name && <Banner tone="warn">Done by {a.impersonator_name} while viewing as {a.actor_name}</Banner>}
              <div className="small muted">{dateTime(a.created_at)}</div></div>
          </div>))}</div>
      )}
    </Card>
  );
}

