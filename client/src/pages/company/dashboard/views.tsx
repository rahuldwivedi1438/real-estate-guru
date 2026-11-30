// Dashboard tab views. Each receives its API payload; parents handle loading and filters.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Avatar, Banner, Button, Card, Empty, IconButton, Kpi, Person, Pill, Progress, Segmented, SelectInput, useToast } from '../../../components/ui';
import { AreaChart, BarChart, Donut, HBars, CHART_COLORS } from '../../../components/charts';
import { Icon } from '../../../components/Icon';
import { post } from '../../../lib/api';
import { date, followUp, inr, inrShort, isOverdue, num, plural, telHref, time, waHref } from '../../../lib/format';
import { statusColor, useMeta } from '../../../lib/meta';
import { fillTemplate } from '../clients/modals';
import { ApprovalsCard, AttendancePill, SeeAll, TopList, type Approval, type Filters } from './parts';

type Top = { sales: { id: number; name: string; n: number; v: number }[]; converted: { id: number; name: string; n: number }[] };
type Range = { from: string; to: string; label: string };

// ---------------- Business ----------------
export type BusinessData = {
  range: Range; kpi: Record<string, number>; top: Top; funnel: { label: string; value: number }[]; sources: { label: string; value: number }[];
  visits: { id: number; name: string; mobile: string; project: string | null; site_visit_at: string; site_visit_status: string | null; assignee: string | null }[];
  expenses: { total: number; byType: { label: string; value: number; n: number }[]; types: string[] };
};
export function BusinessView({ d, f, setF }: { d: BusinessData; f: Filters; setF: (p: Partial<Filters>) => void }) {
  const k = d.kpi; const { meta } = useMeta();
  const funnelColor = (s: string) => ({ blue: '#1E3FBF', violet: '#4A1FD1', purple: '#6D28D9', amber: '#D97706', orange: '#EA580C', green: '#16A34A', red: '#DC2626' } as Record<string, string>)[statusColor(s, meta?.settings)] || '#6A3BF0';
  return (
    <>
      <div className="grid g3">
        <Kpi label="Total leads" value={num(k.totalLeads)} hint={`+${num(k.newInRange)} ${d.range.label.toLowerCase()} · ${num(k.newToday)} new today`} icon="target" to="/leads" />
        <Kpi label="Follow-ups done" value={num(k.followDone)} hint={<>{num(k.followDueToday)} due today · <span style={{ color: k.followOverdue ? 'var(--danger)' : undefined }}>{num(k.followOverdue)} overdue</span></>} icon="clock" tone="amber" to="/leads?tab=today" />
        <Kpi label="Fresh calls today" value={num(k.callsToday)} hint="Calls logged on leads today" icon="phone" tone="blue" />
        <Kpi label="Site visits today" value={num(k.visitsToday)} hint={`${num(k.visitsDoneToday)} done · ${num(k.visitsToday - k.visitsDoneToday)} pending · ${num(k.visitsDone)} done ${d.range.label.toLowerCase()}`} icon="pin" tone="orange" />
        <Kpi label="Sales closed" value={num(k.salesClosed)} hint={`${inrShort(k.salesValue)} booked · ${d.range.label.toLowerCase()}`} icon="rupee" tone="green" to="/clients" />
        <Kpi label="Conversion rate" value={`${k.conversionRate}%`} hint="Lead → token, last 90 days" icon="activity" />
      </div>
      <div className="grid g12">
        <Card title="Lead funnel" sub="All leads in scope, by status">
          <HBars data={d.funnel.map((x) => ({ ...x, color: funnelColor(x.label) }))} />
        </Card>
        <div className="grid g2">
          <TopList title="Top performers · sales closed" rows={d.top.sales} unit="sale" />
          <TopList title="Top 5 · leads converted to clients" rows={d.top.converted} unit="token" />
        </div>
      </div>
      <div className="grid g21">
        <Card title="Today's site visits" actions={<SeeAll to="/leads" />}>
          {!d.visits.length ? <Empty icon="pin" title="No site visits scheduled today" /> : (
            <div className="table-wrap inner"><table className="tbl">
              <thead><tr><th>Lead</th><th>Project</th><th>Time</th><th>Assigned to</th><th>Status</th></tr></thead>
              <tbody>{d.visits.slice(0, 8).map((v) => (
                <tr key={v.id}>
                  <td><Person name={v.name} sub={v.mobile} to={`/leads/${v.id}`} size={28} /></td>
                  <td>{v.project || '—'}</td><td className="nowrap">{time(v.site_visit_at) || '—'}</td><td>{v.assignee || <span className="muted">Unassigned</span>}</td>
                  <td><Pill color={v.site_visit_status === 'Done' ? 'green' : 'amber'}>{v.site_visit_status || 'Scheduled'}</Pill></td>
                </tr>
              ))}</tbody>
            </table>{d.visits.length > 8 && <div className="small muted" style={{ padding: '10px 20px' }}>+ {d.visits.length - 8} more visits today</div>}</div>
          )}
        </Card>
        <Card title="Leads by source">
          {!d.sources.length ? <Empty icon="target" title="No leads yet" /> : <Donut data={d.sources.slice(0, 7)} size={150} center={<><b style={{ fontSize: 18 }}>{num(d.sources.reduce((a, x) => a + x.value, 0))}</b><span className="small muted">leads</span></>} />}
        </Card>
      </div>
      <ExpensesCard e={d.expenses} f={f} setF={setF} range={d.range} />
    </>
  );
}

function ExpensesCard({ e, f, setF, range }: { e: BusinessData['expenses']; f: Filters; setF: (p: Partial<Filters>) => void; range: Range }) {
  return (
    <Card title="Company expenses" sub={`${range.label} · approved and pending claims`}
      actions={<SelectInput aria-label="Expense type" value={f.expenseType} onChange={(x) => setF({ expenseType: x.target.value })} placeholder="All expense types" options={e.types} />}>
      <div className="grid g12" style={{ alignItems: 'center' }}>
        <div><div className="kpi-label slate">Total {range.label.toLowerCase()}</div><div className="kpi-value num" style={{ fontFamily: 'var(--font-display)', fontSize: 26, fontWeight: 800 }}>{inr(e.total)}</div>
          <div className="small muted">{plural(e.byType.reduce((a, x) => a + x.n, 0), 'claim')}</div><div className="mt8"><SeeAll to="/expenses" label="Open expenses" /></div></div>
        {!e.byType.length ? <Empty icon="receipt" title="No expenses in this period" /> : <HBars data={e.byType} format={(v) => inr(v)} />}
      </div>
    </Card>
  );
}

// ---------------- Finance ----------------
type Due = { client_id: number; client: string; mobile: string; unit: string; instalment: string; instalment_id: number; due_date: string; amount: number; assignee: string | null; status: string };
export type FinanceData = {
  range: Range; kpi: Record<string, number>; dues: { today: Due[]; week: Due[]; overdue: Due[] };
  collections: { label: string; value: number }[]; financiers: { name: string; clients: number; sanctioned: number | null; disbursed: number | null; pending: number | null }[];
};
export function FinanceView({ d, company }: { d: FinanceData; company: string }) {
  const k = d.kpi; const { meta } = useMeta(); const toast = useToast();
  const [which, setWhich] = useState<'today' | 'week' | 'overdue'>(d.dues.today.length ? 'today' : d.dues.overdue.length ? 'overdue' : 'week');
  const rows = d.dues[which];
  async function remind(x: Due) {
    const tpl = meta?.settings.messageTemplates?.paymentReminder || 'Dear {name}, your instalment of {amount} for {unit} is due on {date}. — {company}';
    window.open(waHref(x.mobile, fillTemplate(tpl, { name: x.client, amount: inr(x.amount), unit: x.unit, date: date(x.due_date), company })), '_blank', 'noopener');
    try { await post(`/clients/${x.client_id}/share`, { what: 'reminder', channel: 'whatsapp', instalment_id: x.instalment_id }); toast.success(`Reminder to ${x.client} logged`); } catch (e: any) { toast.error(e.message); }
  }
  return (
    <>
      <div className="grid g4">
        <Kpi label={`Deal value (${d.range.label.toLowerCase()})`} value={inrShort(k.dealValue)} hint={plural(k.bookings, 'booking')} icon="rupee" />
        <Kpi label="Token amount received" value={inrShort(k.tokenAmount)} hint={plural(k.bookings, 'token')} icon="wallet" tone="blue" />
        <Kpi label="Total received" value={inrShort(k.totalReceived)} hint={`All ${num(k.activeClients)} active clients · ${inrShort(k.collectedInRange)} ${d.range.label.toLowerCase()}`} icon="checkCircle" tone="green" />
        <Kpi label="Pending amount" value={inrShort(k.pending)} hint={<span style={{ color: k.overdue ? 'var(--danger)' : undefined }}>{inrShort(k.overdue)} overdue</span>} icon="clock" tone={k.overdue ? 'red' : 'amber'} />
      </div>
      <Card title="Today's and upcoming dues" actions={<Segmented value={which} onChange={setWhich} label="Dues" options={[
        { value: 'today', label: `Today (${d.dues.today.length})` }, { value: 'week', label: `Next 7 days (${d.dues.week.length})` }, { value: 'overdue', label: `Overdue (${d.dues.overdue.length})` }]} />}>
        {!rows.length ? <Empty icon="checkCircle" title={which === 'overdue' ? 'Nothing overdue' : 'No dues in this window'} /> : (
          <div className="table-wrap inner"><table className="tbl">
            <thead><tr><th>Client</th><th>Unit</th><th>Instalment</th><th>Due</th><th className="right">Amount</th><th>Assigned</th><th><span className="sr-only">Remind</span></th></tr></thead>
            <tbody>{rows.slice(0, 30).map((x) => (
              <tr key={x.instalment_id}>
                <td><Person name={x.client} to={`/clients/${x.client_id}`} size={28} /></td>
                <td className="small">{x.unit || '—'}</td><td>{x.instalment}</td>
                <td className="nowrap">{isOverdue(x.due_date) ? <Pill color="red">{followUp(x.due_date)}</Pill> : followUp(x.due_date)}</td>
                <td className="right num nowrap strong">{inr(x.amount)}</td><td>{x.assignee || '—'}</td>
                <td><Button size="sm" icon="whatsapp" onClick={() => remind(x)}>Remind</Button></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
      <div className="grid g2">
        <Card title="Collections (₹ lakh)" sub="Receipts recorded per month, last 12 months">
          <AreaChart data={d.collections.map((c) => ({ label: c.label, value: Math.round(c.value / 1e5 * 10) / 10 }))} format={(v) => `${v}`} />
        </Card>
        <Card title="Financier disbursements">
          {!d.financiers.length ? <Empty icon="bank" title="No clients yet" /> : (
            <div className="table-wrap inner"><table className="tbl">
              <thead><tr><th>Financier</th><th className="right">Clients</th><th className="right">Sanctioned</th><th className="right">Disbursed</th><th className="right">Pending</th></tr></thead>
              <tbody>{d.financiers.map((x) => (
                <tr key={x.name}><td className="cell-main">{x.name}</td><td className="right">{x.clients}</td>
                  <td className="right num nowrap">{x.sanctioned == null ? '—' : inrShort(x.sanctioned)}</td><td className="right num nowrap">{x.disbursed == null ? '—' : inrShort(x.disbursed)}</td>
                  <td className="right num nowrap">{x.pending == null ? '—' : inrShort(x.pending)}</td></tr>
              ))}</tbody>
            </table></div>
          )}
        </Card>
      </div>
    </>
  );
}

// ---------------- Employee ----------------
export type EmployeeData = { range: Range; kpi: Record<string, any>; top: Top; week: { label: string; value: number }[]; approvals: Approval[] };
export function EmployeeView({ d }: { d: EmployeeData }) {
  const k = d.kpi;
  const breakdown = Object.entries(k.breakdown as Record<string, number>).map(([r, n]) => `${n} ${r}${n === 1 ? '' : 's'}`).join(' · ');
  return (
    <>
      <div className="grid g4">
        <Kpi label="Total employees" value={num(k.total)} hint={breakdown} icon="users" to="/employees" />
        <Kpi label="Present today" value={num(k.present)} hint={`${num(k.late)} late check-in${k.late === 1 ? '' : 's'}`} icon="usercheck" tone="green" to="/attendance" />
        <Kpi label="Absent" value={num(k.absent + k.notMarked)} hint={`${num(k.absent)} absent · ${num(k.notMarked)} not marked yet`} icon="alert" tone="red" to="/attendance" />
        <Kpi label="On leave" value={num(k.onLeave)} hint={`${num(k.pendingLeave)} pending approval${k.pendingLeave === 1 ? '' : 's'}`} icon="calendar" tone="amber" to="/leave" />
      </div>
      <div className="grid g3">
        <TopList title="Top performers · sales closed" rows={d.top.sales} unit="sale" />
        <TopList title="Top 5 · leads converted" rows={d.top.converted} unit="token" />
        <Card title="Attendance this week" sub="People present each day"><BarChart data={d.week} height={190} /></Card>
      </div>
      <ApprovalsCard items={d.approvals} />
    </>
  );
}

// ---------------- Team (Manager / TL) ----------------
export type TeamData = {
  range: Range; kpi: Record<string, number>; leadsLabel: string; top: Top; approvals: Approval[];
  members: { id: number; name: string; role: string; base: string; leads: number; calls: number; visits: number; sales: number; today: string }[];
};
export function TeamView({ d, isManager }: { d: TeamData; isManager: boolean }) {
  const k = d.kpi;
  return (
    <>
      <div className="grid g4">
        <Kpi label="Team leads" value={num(k.leads)} hint={d.leadsLabel} icon="target" to="/leads" />
        <Kpi label="Follow-ups due today" value={num(k.followDueToday)} hint={<span style={{ color: k.followOverdue ? 'var(--danger)' : undefined }}>{num(k.followOverdue)} overdue</span>} icon="clock" tone="amber" to="/leads?tab=today" />
        <Kpi label="Site visits today" value={num(k.visitsToday)} hint={`${num(k.visitsDoneToday)} done`} icon="pin" tone="orange" />
        <Kpi label="Sales closed" value={num(k.sales)} hint={`${d.range.label}${k.target ? ` · monthly target ${num(k.target)}` : ''}`} icon="rupee" tone="green" to="/clients" />
      </div>
      {isManager && k.unassigned > 0 && <Banner tone="warn" action={<Button size="sm" to="/leads?tab=unassigned">Assign now</Button>}>{plural(k.unassigned, 'lead')} {k.unassigned === 1 ? 'is' : 'are'} unassigned.</Banner>}
      <Card title={isManager ? 'My team' : 'My executives'} sub={`${d.range.label} · visits and sales; calls are today`} actions={<Button size="sm" icon="assign" to="/leads?tab=unassigned">Assign leads</Button>}>
        {!d.members.length ? <Empty icon="users" title="No one reports to you yet" /> : (
          <div className="table-wrap inner"><table className="tbl">
            <thead><tr><th>Team member</th><th>Role</th><th className="right">Leads</th><th className="right">Calls today</th><th className="right">Visits</th><th className="right">Sales</th><th>Today</th></tr></thead>
            <tbody>{d.members.map((m) => (
              <tr key={m.id}>
                <td><Person name={m.name} to={`/employees/${m.id}`} size={28} /></td>
                <td>{m.base === 'tl' ? 'TL' : m.base === 'executive' ? 'Executive' : m.role}</td>
                <td className="right num">{num(m.leads)}</td><td className="right num">{num(m.calls)}</td><td className="right num">{num(m.visits)}</td><td className="right num strong">{num(m.sales)}</td>
                <td><AttendancePill state={m.today} /></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
      <div className="grid g12">
        <TopList title="Top performers in my teams" rows={d.top.sales} unit="sale" />
        <ApprovalsCard title="Waiting for my approval" items={d.approvals} showApprover={false} />
      </div>
    </>
  );
}

// ---------------- Personal (Executive) ----------------
type FollowRow = { id: number; name: string; mobile: string; status: string; priority?: string; next_followup: string; project: string | null };
export type PersonalData = {
  kpi: Record<string, number>; followups: FollowRow[]; upcoming: FollowRow[]; mustMark: boolean;
  attendance: { type: string; check_in: string | null; check_out: string | null; location: string | null; selfie: string | null; late: number } | null;
};
export function PersonalView({ d, name }: { d: PersonalData; name: string }) {
  const k = d.kpi; const a = d.attendance; const [all, setAll] = useState(false);
  const hour = new Date().getHours(); const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  return (
    <>
      <section className="hero-card" style={{ background: 'var(--night-grad)' }}>
        <div className="row between wrap gap12">
          <div><div style={{ color: '#C9C3F5', fontSize: 13 }}>{greet}</div><div style={{ fontFamily: 'var(--font-display)', fontSize: 22, fontWeight: 800, color: '#fff' }}>{name}</div></div>
          {d.mustMark && (
            <div className="row gap12" style={{ background: 'rgba(255,255,255,0.12)', borderRadius: 14, padding: '10px 14px', color: '#EEF0FF' }}>
              <Icon name={a?.check_in ? 'checkCircle' : 'clock'} size={20} />
              <div className="small">
                {a?.check_in ? <><b style={{ color: '#fff' }}>{a.check_out ? 'Checked out' : 'Checked in'} {time(a.check_out || a.check_in)}</b><div>{a.location || 'Location captured'}{a.selfie ? ' · selfie verified' : ''}{a.late ? ' · late' : ''}</div></>
                  : a ? <b style={{ color: '#fff' }}>{a.type} today</b> : <><b style={{ color: '#fff' }}>Not checked in yet</b><div>Mark attendance to start your day</div></>}
              </div>
              {(!a || (a.check_in && !a.check_out)) && <Button size="sm" to="/attendance">{a ? 'Check out' : 'Check in'}</Button>}
            </div>
          )}
        </div>
      </section>
      <div className="grid g4">
        <Kpi label="Today's calls" value={num(k.callsToday)} hint={`${num(k.callsYesterday)} yesterday`} icon="phone" />
        <Kpi label="Follow-ups due" value={num(k.followDueToday + k.followOverdue)} hint={<span style={{ color: k.followOverdue ? 'var(--danger)' : undefined }}>{num(k.followOverdue)} overdue</span>} icon="clock" tone="amber" to="/leads?tab=today" />
        <Kpi label="Site visits" value={num(k.visitsToday)} hint={`${num(k.visitsDoneToday)} done today`} icon="pin" tone="orange" />
        <Kpi label="Sales closed" value={num(k.salesMonth)} hint={`This month${k.target ? ` · target ${num(k.target)}` : ''}`} icon="rupee" tone="green" to="/clients" />
      </div>
      <div className="grid g21" style={{ alignItems: 'start' }}>
        <Card title="My follow-ups today" sub={`${num(d.followups.length)} due or overdue · ${num(k.myLeads)} open leads`} actions={<SeeAll to="/leads" label="See all" />}>
          {!d.followups.length ? <Empty icon="checkCircle" title="You're all caught up">No follow-ups due today.</Empty> : (
            <div className="list">
              {(all ? d.followups : d.followups.slice(0, 6)).map((l) => <FollowItem key={l.id} l={l} />)}
              {d.followups.length > 6 && <Button variant="ghost" size="sm" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${d.followups.length}`}</Button>}
            </div>
          )}
        </Card>
        <div className="col gap16">
          <Card title="My targets">
            <div className="col gap12">
              <Target label="Sales this month" v={k.salesMonth} t={k.target} />
              <Target label="Visits this week" v={k.visitsWeek} t={Math.max(k.visitsWeek, Math.ceil((k.target || 0) * 2))} />
              <div className="small muted">Targets are set by your manager on your employee profile.</div>
            </div>
          </Card>
          <Card title="Coming up">
            {!d.upcoming.length ? <div className="muted">No upcoming follow-ups scheduled.</div> : (
              <div className="list">{d.upcoming.map((l) => (
                <Link key={l.id} to={`/leads/${l.id}`} className="list-item" style={{ color: 'inherit' }}>
                  <Avatar name={l.name} size={30} /><span className="grow"><b>{l.name}</b><div className="small muted">{l.project || '—'}</div></span><span className="small nowrap">{followUp(l.next_followup)}</span>
                </Link>
              ))}</div>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
function Target({ label, v, t }: { label: string; v: number; t: number }) {
  return <div className="col gap4"><div className="row between small"><span className="slate">{label}</span><b className="num">{num(v)}{t ? ` / ${num(t)}` : ''}</b></div><Progress value={v} max={t || Math.max(1, v)} tone={t && v >= t ? 'ok' : undefined} /></div>;
}
function FollowItem({ l }: { l: FollowRow }) {
  const over = isOverdue(l.next_followup);
  return (
    <div className="list-item" style={{ flexWrap: 'wrap' }}>
      <Link to={`/leads/${l.id}`} className="person grow" style={{ color: 'inherit', minWidth: 200 }}>
        <Avatar name={l.name} size={36} />
        <span style={{ minWidth: 0 }}><b style={{ display: 'block' }}>{l.name || l.mobile}</b><span className="small muted">{l.mobile}</span>
          <span className="row wrap gap4 mt8" style={{ marginTop: 4 }}><Pill color={statusColor(l.status)}>{l.status}</Pill><span className="small slate">{l.project || ''}</span></span></span>
      </Link>
      <span className="small nowrap strong" style={{ color: over ? 'var(--danger)' : 'var(--ink)' }}>{followUp(l.next_followup)}</span>
      <span className="row gap4">
        <a className="btn btn-secondary btn-sm" href={telHref(l.mobile)}><Icon name="phone" size={15} />Call</a>
        <a className="btn btn-whatsapp btn-sm" href={waHref(l.mobile)} target="_blank" rel="noreferrer"><Icon name="whatsapp" size={15} />WhatsApp</a>
        <IconButton icon="statusUpdate" label={`Update ${l.name}`} to={`/leads/${l.id}`} />
      </span>
    </div>
  );
}

// ---------------- Reception / HR ----------------
export type HrData = {
  kpi: Record<string, any>; appointmentsAreToday: boolean; myRequests: { id: number; category: string; description: string; amount: number | null; created_at: string }[];
  people: { id: number; name: string; role: string; state: string; check_in: string | null; marked_by_name: string | null; location: string | null }[];
  appointments: { id: number; visitor_name: string; mobile: string | null; purpose: string | null; project: string | null; met_with_name: string | null; in_time: string | null; out_time: string | null; lead_id: number | null; lead_name: string | null }[];
};
export function HrView({ d, me, onReload, canMark }: { d: HrData; me: string; onReload: () => void; canMark: boolean }) {
  const k = d.kpi; const toast = useToast(); const [busy, setBusy] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const pending = d.people.filter((p) => p.state === 'Not marked');
  const list = showAll ? d.people : pending;
  async function mark(id: number, type: string) {
    setBusy(`${id}${type}`);
    try { await post('/dashboard/hr/mark', { user_id: id, type }); toast.success('Attendance marked'); onReload(); } catch (e: any) { toast.error(e.message); } finally { setBusy(null); }
  }
  return (
    <>
      <div className="grid g4">
        <Kpi label="Present" value={num(k.present)} hint={`of ${num(k.mustMark)} who must mark · ${num(k.late)} late`} icon="usercheck" tone="green" to="/attendance" />
        <Kpi label="Not marked yet" value={num(k.notMarked)} hint={`Shift started ${k.shiftStart} · ${num(k.onLeave)} on leave`} icon="clock" tone="amber" />
        <Kpi label="Walk-ins today" value={num(k.walkins)} hint={`${num(k.converted)} converted to leads`} icon="visitor" tone="blue" />
        <Kpi label="My open requests" value={num(k.myOpenRequests)} hint={k.myOpenRequests ? 'Awaiting Director / Admin' : 'Nothing pending'} icon="inbox" to="/requests" />
      </div>
      <div className="grid g21" style={{ alignItems: 'start' }}>
        <Card title="Mark attendance for employees" sub={`Logged as marked by ${me}`} actions={<Segmented value={showAll ? 'all' : 'pending'} onChange={(v) => setShowAll(v === 'all')} label="Show"
          options={[{ value: 'pending', label: `Not marked (${pending.length})` }, { value: 'all', label: 'Everyone' }]} />}>
          {!list.length ? <Empty icon="checkCircle" title="Everyone has marked attendance" /> : (
            <div className="table-wrap inner"><table className="tbl">
              <thead><tr><th>Employee</th><th>Status</th>{canMark && <th>Mark</th>}</tr></thead>
              <tbody>{list.map((p) => (
                <tr key={p.id}>
                  <td><Person name={p.name} sub={p.role} size={28} /></td>
                  <td><AttendancePill state={p.state} />{p.check_in && <div className="cell-sub">{time(p.check_in)}{p.marked_by_name && p.marked_by_name !== p.name ? ` · by ${p.marked_by_name}` : ''}</div>}</td>
                  {canMark && <td className="actions">{['Present', 'Absent', 'Half day'].map((t) => (
                    <Button key={t} size="sm" variant={t === 'Present' ? 'secondary' : 'ghost'} loading={busy === `${p.id}${t}`} onClick={() => mark(p.id, t)} style={{ marginRight: 4 }}>{t}</Button>
                  ))}</td>}
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </Card>
        <div className="col gap16">
          <Card title="Appointment log" sub={d.appointmentsAreToday ? 'Today' : 'No walk-ins today — showing recent'} actions={<SeeAll to="/requests" label="Log visitor" />}>
            {!d.appointments.length ? <Empty icon="visitor" title="No visitors logged" /> : (
              <div className="list">{d.appointments.map((x) => (
                <div key={x.id} className="list-item" style={{ alignItems: 'flex-start' }}>
                  <Avatar name={x.visitor_name} size={32} />
                  <span className="grow"><b>{x.visitor_name}</b><div className="small slate">{[x.purpose, x.project].filter(Boolean).join(' · ')}</div>
                    <div className="small muted">Met {x.met_with_name || '—'} · in {time(x.in_time)}{x.out_time ? ` · out ${time(x.out_time)}` : ''}</div></span>
                  {x.lead_id ? <Link to={`/leads/${x.lead_id}`} className="small">Lead created</Link>
                    : <Button size="sm" to={`/leads?add=1&name=${encodeURIComponent(x.visitor_name)}&mobile=${encodeURIComponent(x.mobile || '')}&source=Walk-in`}>Create lead</Button>}
                </div>
              ))}</div>
            )}
          </Card>
          <Card title="Quick links">
            <div className="grid g2" style={{ gap: 8 }}>
              <Button icon="calendarCheck" to="/attendance">Attendance</Button><Button icon="calendar" to="/leave">Leave ({num(k.pendingLeave)})</Button>
              <Button icon="plus" to="/leads?add=1">Add lead</Button><Button icon="receipt" to="/expenses">Expenses</Button>
              <Button icon="inbox" to="/requests">Requests</Button><Button icon="help" to="/support">Support</Button>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}

export { CHART_COLORS };
