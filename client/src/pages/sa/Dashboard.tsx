// Super Admin dashboard (PRD §5.1): customers, subscriptions, revenue and support at a glance.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Page } from '../../layouts/Shell';
import { Button, Card, Empty, ErrorState, Kpi, Loading, PageHeader, Person, Pill, Segmented, useToast } from '../../components/ui';
import { AreaChart, Donut, HBars } from '../../components/charts';
import { useFetch } from '../../lib/hooks';
import { download, get, post } from '../../lib/api';
import { date, inr, inrShort, num, shortDate } from '../../lib/format';
import { statusColor } from '../../lib/meta';
import { CustomerFormModal, durationLabel, useSaCan } from './components';
import { useNavigate } from 'react-router-dom';
import { useEffect } from 'react';

type Range = 'today' | 'week' | 'month' | 'lastmonth' | 'year' | 'custom';
const PLAN_COLORS: Record<string, string> = { Free: '#A9B6F5', Basic: '#2448F0', Gold: '#6A3BF0', Premium: '#1A1452' };

export default function SaDashboard() {
  const can = useSaCan(); const toast = useToast(); const nav = useNavigate();
  const [range, setRange] = useState<Range>('month');
  const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const [plan, setPlan] = useState(''); const [status, setStatus] = useState('');
  const [trend, setTrend] = useState<'daily' | 'monthly' | 'yearly'>('monthly');
  const [add, setAdd] = useState(false);
  const [plans, setPlans] = useState<{ id: number; name: string }[]>([]);
  useEffect(() => { get('/meta/platform').then((m) => setPlans(m.plans)).catch(() => {}); }, []);
  const { data: d, error, loading, reload } = useFetch<any>('/sa/dashboard', { range, from: range === 'custom' ? from : undefined, to: range === 'custom' ? to : undefined, plan, status, trend });

  async function remind(id: number, name: string) {
    try { await post(`/sa/customers/${id}/remind`); toast.success(`Reminder sent to ${name}`); } catch (e: any) { toast.error(e.message); }
  }
  const rangeLabel = { today: 'today', week: 'this week', month: 'last 30 days', lastmonth: 'last month', year: 'this year', custom: 'selected range' }[range];

  return (
    <Page>
      <PageHeader title="Platform" accent="dashboard" lede="Customers, subscriptions and revenue across Real eState Guru"
        actions={<>
          {can('customers', 'add') && <Button variant="primary" icon="plus" onClick={() => setAdd(true)}>Add customer</Button>}
          {can('payments', 'export') && <Button icon="export" onClick={() => download('/sa/payments/export', { range, from, to, plan }, 'payments.csv')}>Export</Button>}
        </>} />

      <div className="sa-filters">
        <Segmented value={range} onChange={setRange} label="Date range" options={[{ value: 'today', label: 'Today' }, { value: 'week', label: 'This week' }, { value: 'month', label: '30 days' }, { value: 'lastmonth', label: 'Last month' }, { value: 'year', label: 'This year' }, { value: 'custom', label: 'Custom' }]} />
        {range === 'custom' && <>
          <input className="input" style={{ width: 160, height: 38 }} type="date" aria-label="From" value={from} onChange={(e) => setFrom(e.target.value)} />
          <input className="input" style={{ width: 160, height: 38 }} type="date" aria-label="To" value={to} onChange={(e) => setTo(e.target.value)} />
        </>}
        <select className="select" aria-label="Plan" value={plan} onChange={(e) => setPlan(e.target.value)}>
          <option value="">All plans</option>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select className="select" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>{['Active', 'Inactive', 'Suspended'].map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>

      {error ? <ErrorState message={error} onRetry={reload} /> : !d ? <Loading /> : <div className="col gap20" style={{ opacity: loading ? 0.6 : 1 }}>
        <div className="grid g4">
          <Kpi label="Total customers" value={num(d.counts.total)} hint={`+${d.newThisMonth} this month · ${d.counts.suspended || 0} suspended`} icon="building" to="/sa/customers" />
          <Kpi label="Active paid plans" value={num(d.paidActive)} hint={Object.entries(d.byPlan).filter(([k]) => k !== 'Free').map(([k, v]) => `${k} ${v}`).join(' · ')} icon="tag" />
          <Kpi label={`Revenue (${rangeLabel})`} value={inrShort(d.revenue.range)} hint={`MRR ${inrShort(d.revenue.mrr)} · ARR ${inrShort(d.revenue.arr)}`} icon="rupee" tone="green" to="/sa/payments" />
          <Kpi label="Expiring in 7 days" value={num(d.expiring7)} hint={`${d.expiring1} expire tomorrow · ${d.expired} expired`} icon="clock" tone="amber" to="/sa/customers?tab=expiring" />
        </div>
        <div className="grid g4">
          <MiniStat label="New purchases today" value={num(d.purchases.today.n)} sub={inr(d.purchases.today.amt)} />
          <MiniStat label="Last 7 days" value={num(d.purchases.d7.n)} sub={inr(d.purchases.d7.amt)} />
          <MiniStat label="Last 30 days" value={num(d.purchases.d30.n)} sub={inr(d.purchases.d30.amt)} />
          <MiniStat label={`Discount given (${rangeLabel})`} value={inrShort(d.revenue.discount)} sub={`Top plan ${d.topPlan || '—'} · ${d.topDuration || '—'}`} />
        </div>

        <div className="grid g21">
          <Card title="Revenue trend" sub={`All-time collected ${inrShort(d.revenue.total)}`}
            actions={<Segmented value={trend} onChange={setTrend} label="Granularity" options={[{ value: 'daily', label: 'Daily' }, { value: 'monthly', label: 'Monthly' }, { value: 'yearly', label: 'Yearly' }]} />}>
            <AreaChart data={d.trend} format={(v) => inrShort(v).replace('₹ ', '')} />
          </Card>
          <Card title="Customers by plan">
            <Donut data={Object.entries(d.byPlan).map(([label, value]) => ({ label, value: value as number, color: PLAN_COLORS[label] }))}
              center={<><b style={{ fontFamily: 'var(--font-display)', fontSize: 22 }}>{d.counts.total}</b><span className="small muted">customers</span></>} />
          </Card>
        </div>

        <div className="sa-2col">
          <Card title="Plans near expiry" sub="Next 7 days" actions={<Button size="sm" variant="ghost" to="/sa/customers?tab=expiring">View all</Button>} flush>
            {!d.nearExpiry.length ? <Empty icon="clock" title="No plans expire this week" /> : (
              <div className="table-wrap inner" style={{ margin: 0 }}><table className="tbl">
                <thead><tr><th>Customer</th><th>Plan</th><th>Expires</th><th className="hide-mobile">Autopay</th><th /></tr></thead>
                <tbody>{d.nearExpiry.map((c: any) => (
                  <tr key={c.id}>
                    <td><Person name={c.name} sub={c.city} to={`/sa/customers/${c.id}`} /></td>
                    <td><Pill color="violet" dot={false}>{c.plan}</Pill></td>
                    <td className="nowrap">{expiryLabel(c.expiry)}</td>
                    <td className="hide-mobile">{c.autopay ? <Pill color="green">On</Pill> : <Pill color="gray">Off</Pill>}</td>
                    <td className="right nowrap">{c.autopay ? <Button size="sm" onClick={() => nav(`/sa/customers/${c.id}`)}>View</Button> : <Button size="sm" icon="remind" onClick={() => remind(c.id, c.name)}>Remind</Button>}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </Card>
          <Card title="Recent purchases" actions={<Button size="sm" variant="ghost" to="/sa/payments">Payments</Button>} flush>
            <div className="table-wrap inner" style={{ margin: 0 }}><table className="tbl">
              <thead><tr><th>Customer</th><th>Plan</th><th className="right">Amount</th><th /></tr></thead>
              <tbody>{d.recent.map((p: any) => (
                <tr key={p.id}>
                  <td><Person name={p.company} sub={shortDate(p.created_at)} to={`/sa/customers/${p.company_id}`} /></td>
                  <td className="nowrap">{p.plan} · {durationLabel(p.months)}</td>
                  <td className="right num strong nowrap">{inr(p.amount)}</td>
                  <td><Pill color={statusColor(p.status === 'Success' ? 'Verified' : p.status)}>{p.status === 'Success' ? 'Verified' : p.status}</Pill></td>
                </tr>
              ))}</tbody>
            </table></div>
          </Card>
        </div>

        <div className="sa-2col">
          <Card title="Revenue by plan" sub={rangeLabel}>
            {d.revenueByPlan.length ? <HBars data={d.revenueByPlan.map((x: any) => ({ label: `${x.name} (${x.n})`, value: x.amount, color: PLAN_COLORS[x.name] }))} format={inrShort} /> : <Empty icon="rupee" title="No revenue in this range" />}
          </Card>
          <Card title="Support tickets" sub={`${d.slaBreached} past SLA`} actions={<Button size="sm" variant="ghost" to="/sa/tickets">Open</Button>}>
            <div className="grid g3" style={{ gap: 10 }}>
              {['New', 'Open', 'In progress', 'Noted', 'Fixed', 'Closed'].map((s) => (
                <Link key={s} to={`/sa/tickets?status=${encodeURIComponent(s)}`} className="sa-mini-stat" style={{ color: 'inherit' }}>
                  <span className="small slate">{s}</span><b>{d.tickets[s] || 0}</b>
                </Link>
              ))}
            </div>
            <div className="row wrap small slate mt16" style={{ gap: 16 }}>
              <span>Open by age:</span><span>&lt; 1 day <b>{d.ticketAges.lt1d}</b></span><span>1–3 days <b>{d.ticketAges.d1to3}</b></span><span>&gt; 3 days <b>{d.ticketAges.gt3d}</b></span>
            </div>
          </Card>
        </div>
      </div>}
      <CustomerFormModal open={add} onClose={() => setAdd(false)} onSaved={(id) => nav(`/sa/customers/${id}`)} />
    </Page>
  );
}

function MiniStat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return <div className="sa-mini-stat"><span className="small slate">{label}</span><b className="num">{value}</b><span className="small muted">{sub}</span></div>;
}
export function expiryLabel(d?: string | null) {
  if (!d) return '—';
  const t = new Date(); t.setHours(0, 0, 0, 0); const x = new Date(`${d}T00:00:00`);
  const diff = Math.round((x.getTime() - t.getTime()) / 86400000);
  if (diff === 0) return 'Today'; if (diff === 1) return 'Tomorrow'; if (diff < 0) return `Expired ${shortDate(d)}`;
  return date(d);
}
