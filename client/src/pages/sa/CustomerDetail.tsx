// Customer details — profile, subscription, usage vs limits, payments, tickets, activity (PRD §5.3).
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Page } from '../../layouts/Shell';
import { Banner, Button, Card, ConfirmDialog, Empty, ErrorState, IconButton, KV, Loading, PageHeader, Pill, Progress, Tabs, useToast } from '../../components/ui';
import { Icon } from '../../components/Icon';
import { useFetch } from '../../lib/hooks';
import { del, post } from '../../lib/api';
import { ago, date, dateTime, inr, initials, num } from '../../lib/format';
import { statusColor } from '../../lib/meta';
import { ChangePlanModal, CustomerFormModal, InvoiceModal, ThemeModal, THEMES, durationLabel, themeName, useSaCan } from './components';
import { StatusPill } from './Customers';

type Tab = 'overview' | 'subscription' | 'payments' | 'tickets' | 'activity';
const ACTION_LABEL: Record<string, string> = {
  create: 'Customer created', update: 'Profile updated', change_plan: 'Plan changed', extend_validity: 'Validity extended', change_theme: 'Theme changed',
  send_reminder: 'Renewal reminder sent', deactivate: 'Deactivated', reactivate: 'Reactivated', login: 'User logged in', logout: 'User logged out',
  export: 'Data exported', impersonate_start: 'Impersonation started', impersonate_end: 'Impersonation ended', ticket_status: 'Ticket status changed',
  convert_to_client: 'Lead converted to client', subscribe: 'Subscription purchased', permission_change: 'Permissions changed',
};

export default function SaCustomerDetail() {
  const { id } = useParams(); const can = useSaCan(); const toast = useToast(); const nav = useNavigate();
  const { data, error, loading, reload } = useFetch<any>(`/sa/customers/${id}`);
  const [tab, setTab] = useState<Tab>('overview');
  const [planMode, setPlanMode] = useState<'change' | 'extend' | null>(null);
  const [edit, setEdit] = useState(false); const [theme, setTheme] = useState(false);
  const [confirm, setConfirm] = useState<'deactivate' | 'delete' | null>(null);
  const [invoice, setInvoice] = useState<number | null>(null);

  if (error) return <Page><ErrorState message={error} onRetry={reload} /></Page>;
  if (!data) return <Page><Loading /></Page>;
  const c = data.customer; const s = data.subscription; const lp = data.lastPayment;
  const edit_ = can('customers', 'edit');

  async function reactivate() { try { await post(`/sa/customers/${c.id}/status`, { status: 'Active' }); toast.success('Customer reactivated'); reload(); } catch (e: any) { toast.error(e.message); } }
  async function remind() { try { await post(`/sa/customers/${c.id}/remind`); toast.success('Renewal reminder sent to Admin and Directors'); reload(); } catch (e: any) { toast.error(e.message); } }

  return (
    <Page>
      <PageHeader title="Customer" accent="details" crumbs={[{ label: 'Customers', to: '/sa/customers' }, { label: c.name }]} />
      <section className="card" style={{ opacity: loading ? 0.7 : 1 }}>
        <div className="row between wrap gap16">
          <div className="sa-hero">
            <span className="logo" style={{ background: THEMES.find((t) => t.key === c.theme)?.hero }}>{c.logo ? <img src={c.logo} alt="" style={{ width: '100%', height: '100%', borderRadius: 16, objectFit: 'cover' }} /> : initials(c.name)}</span>
            <div className="col gap4">
              <h2 style={{ fontSize: 22, fontWeight: 800 }}>{c.name}</h2>
              <div className="row wrap gap4">
                {s.plan && <Pill color="violet" dot={false}>{s.plan.name} · {durationLabel(s.months || 12)}</Pill>}
                <StatusPill bucket={c.bucket} status={c.status} />
                <Pill color={s.autopay ? 'green' : 'gray'}>Autopay {s.autopay ? 'on' : 'off'}</Pill>
              </div>
              <div className="small muted">Customer since {date(c.created_at)} · ID {c.code}</div>
            </div>
          </div>
          {edit_ && <div className="toolbar">
            <Button icon="tag" onClick={() => setPlanMode('change')}>Change plan</Button>
            <Button icon="extend" onClick={() => setPlanMode('extend')}>Extend validity</Button>
            {c.status === 'Active' ? <Button variant="danger-outline" icon="lock" onClick={() => setConfirm('deactivate')}>Deactivate</Button> : <Button variant="success" icon="refresh" onClick={reactivate}>Reactivate</Button>}
            <Button variant="primary" icon="edit" onClick={() => setEdit(true)}>Edit</Button>
            {can('customers', 'delete') && <IconButton icon="trash" label="Delete customer" className="lg" onClick={() => setConfirm('delete')} />}
          </div>}
        </div>
      </section>

      {s.state !== 'active' && <Banner tone={s.state === 'grace' ? 'warn' : 'danger'} action={edit_ ? <Button size="sm" onClick={() => setPlanMode('extend')}>Extend validity</Button> : undefined}>
        {s.state === 'grace' ? `Plan expired on ${date(s.expiry)} — grace period until ${date(s.graceEnds)} (Admin / Director read-only).` : `Plan and grace period ended on ${date(s.graceEnds)} — only the renewal page is available to this customer.`}
      </Banner>}

      <Tabs value={tab} onChange={setTab} options={[{ value: 'overview', label: 'Overview' }, { value: 'subscription', label: 'Subscription' }, { value: 'payments', label: `Payments (${data.payments.length})` }, { value: 'tickets', label: `Tickets (${data.tickets.length})` }, { value: 'activity', label: 'Activity' }]} />

      {tab === 'overview' && <div className="grid g21">
        <div className="col gap16">
          <Card title="Company profile">
            <KV items={[
              ['Owner / Director', c.owner_name], ['Email', c.email && <a href={`mailto:${c.email}`}>{c.email}</a>], ['Mobile', c.mobile],
              ['Admin login', data.admin ? `${data.admin.name} · ${data.admin.mobile}` : '—'],
              ['Website', c.website && <a href={c.website} target="_blank" rel="noreferrer">{c.website.replace(/^https?:\/\//, '')}</a>],
              ['GSTIN', c.gstin], ['PAN', c.pan], ['RERA agent no.', c.rera], ['ID proof', c.id_proof], ['Address', c.address],
              ['Map location', c.map_url ? <a href={c.map_url} target="_blank" rel="noreferrer">View map</a> : '—'],
              ['POC name', c.poc_name], ['POC contact', [c.poc_mobile, c.poc_email].filter(Boolean).join(' · ') || '—'],
            ]} />
          </Card>
          <PaymentsCard payments={data.payments.slice(0, 5)} onInvoice={setInvoice} />
        </div>
        <div className="col gap16">
          <UsageCard s={s} />
          <SubscriptionCard s={s} lp={lp} onRemind={edit_ ? remind : undefined} />
          <Card title="Theme & colour pattern">
            <div className="row between wrap">
              <div className="row"><span className="sa-swatch-chip" style={{ background: THEMES.find((t) => t.key === c.theme)?.hero }} /><div><b>{themeName(c.theme)}</b><div className="small muted">{c.theme === 'indigo' ? 'Inherits the platform default' : 'Custom theme for this customer'}</div></div></div>
              {edit_ && <Button size="sm" icon="theme" onClick={() => setTheme(true)}>Change theme</Button>}
            </div>
          </Card>
        </div>
      </div>}

      {tab === 'subscription' && <div className="sa-2col">
        <div className="col gap16"><SubscriptionCard s={s} lp={lp} onRemind={edit_ ? remind : undefined} /><UsageCard s={s} /></div>
        <Card title="Plan changes" sub="Every manual change needs a reason">
          {!data.planChanges.length ? <Empty icon="tag" title="No plan changes yet" /> : <div className="timeline">
            {data.planChanges.map((p: any) => (
              <div key={p.id} className="tl-item"><span className="tl-ico"><Icon name="tag" size={15} /></span>
                <div><b>{p.from_plan && p.from_plan !== p.to_plan ? `${p.from_plan} → ${p.to_plan}` : p.to_plan || 'Validity change'}</b>
                  <div className="small slate">{p.old_expiry ? `${date(p.old_expiry)} → ` : 'Valid till '}{date(p.new_expiry)}</div>
                  <div className="small">“{p.reason}”</div>
                  <div className="small muted">{p.by_name} · {dateTime(p.created_at)}</div></div></div>
            ))}
          </div>}
        </Card>
      </div>}

      {tab === 'payments' && <PaymentsCard payments={data.payments} onInvoice={setInvoice} full />}

      {tab === 'tickets' && <Card title="Tickets raised" flush>
        {!data.tickets.length ? <Empty icon="help" title="No tickets from this customer" /> : <div className="table-wrap inner" style={{ margin: 0 }}><table className="tbl">
          <thead><tr><th>Ticket</th><th>Subject</th><th>Raised by</th><th>Priority</th><th>Status</th><th>Created</th></tr></thead>
          <tbody>{data.tickets.map((t: any) => (
            <tr key={t.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/sa/tickets?open=${t.id}`)}>
              <td className="strong">{t.code}</td><td>{t.subject}</td><td>{t.raised_by_name}</td>
              <td><Pill color={statusColor(t.priority)}>{t.priority}</Pill></td><td><Pill color={statusColor(t.status)}>{t.status}</Pill></td><td className="nowrap">{ago(t.created_at)}</td>
            </tr>
          ))}</tbody>
        </table></div>}
      </Card>}

      {tab === 'activity' && <Card title="Activity log">
        {!data.activity.length ? <Empty icon="activity" title="No activity yet" /> : <div className="timeline">
          {data.activity.map((a: any) => {
            const det = (() => { try { return JSON.parse(a.details || '{}'); } catch { return {}; } })();
            return (
              <div key={a.id} className="tl-item"><span className="tl-ico"><Icon name="activity" size={15} /></span>
                <div><b>{ACTION_LABEL[a.action] || a.action.replace(/_/g, ' ')}</b>{a.entity && a.entity !== 'company' && <span className="muted"> · {a.entity}</span>}
                  {det.reason && <div className="small">“{det.reason}”</div>}
                  <div className="small muted">{a.actor_name}{a.impersonator_name ? ` (as ${a.impersonator_name})` : ''} · {dateTime(a.created_at)}</div></div></div>
            );
          })}
        </div>}
      </Card>}

      <ChangePlanModal open={!!planMode} mode={planMode || 'change'} customer={c} onClose={() => setPlanMode(null)} onSaved={reload} />
      <CustomerFormModal open={edit} initial={c} onClose={() => setEdit(false)} onSaved={() => reload()} />
      <ThemeModal open={theme} customer={c} onClose={() => setTheme(false)} onSaved={reload} />
      <InvoiceModal paymentId={invoice} onClose={() => setInvoice(null)} />
      <ConfirmDialog open={confirm === 'deactivate'} onClose={() => setConfirm(null)} title={`Deactivate ${c.name}?`} danger confirmLabel="Deactivate"
        message="Every user of this company is logged out and cannot log in until you reactivate it." reasonLabel="Reason" reasonRequired
        onConfirm={async (r) => { await post(`/sa/customers/${c.id}/status`, { status: 'Inactive', reason: r }); toast.success('Customer deactivated'); reload(); }} />
      <ConfirmDialog open={confirm === 'delete'} onClose={() => setConfirm(null)} title={`Delete ${c.name}?`} danger confirmLabel="Delete customer"
        message="Soft delete: the customer is hidden and logins stop. Data is kept per the retention policy." reasonLabel="Reason" reasonRequired
        onConfirm={async (r) => { await del(`/sa/customers/${c.id}`, { reason: r }); toast.success('Customer deleted'); nav('/sa/customers'); }} />
    </Page>
  );
}

function UsageCard({ s }: { s: any }) {
  const rows: [string, number, number][] = [['Leads', s.usage.leads, s.limits.leads], ['Employees', s.usage.employees, s.limits.employees], ['Directors', s.usage.directors, s.limits.directors]];
  return (
    <Card title="Usage vs plan limits">
      <div className="col gap16">
        {rows.map(([l, u, m]) => (
          <div key={l} className="sa-usage-row">
            <div className="row between"><span className="slate">{l}</span><b className="num">{num(u)} / {num(m)}</b></div>
            <Progress value={u} max={m} />
          </div>
        ))}
        <div className="small muted">Admin is warned at 90% of any limit and blocked at 100% until upgrade.</div>
      </div>
    </Card>
  );
}

function SubscriptionCard({ s, lp, onRemind }: { s: any; lp: any; onRemind?: () => void }) {
  return (
    <Card title="Current subscription" actions={onRemind ? <Button size="sm" icon="remind" onClick={onRemind}>Send reminder</Button> : undefined}>
      <KV items={[
        ['Plan', s.plan?.name || '—'], ['Duration', s.months ? durationLabel(s.months) : '—'], ['Start', date(s.start)], ['Expiry', <>{date(s.expiry)} {s.state === 'active' && <span className="muted small">({s.daysLeft} days left)</span>}</>],
        ...(lp ? [['List price', inr(lp.list_price)], ['Discount', lp.discount ? `${Math.round((lp.discount / lp.list_price) * 100)}% · ${inr(lp.discount)}` : '—'], ['GST', inr(lp.tax)], ['Paid', <b key="p">{inr(lp.amount)}</b>]] as [string, React.ReactNode][] : [['Last payment', 'None — Free / manual plan']] as [string, React.ReactNode][]),
      ]} />
    </Card>
  );
}

function PaymentsCard({ payments, onInvoice, full }: { payments: any[]; onInvoice: (id: number) => void; full?: boolean }) {
  return (
    <Card title="Payment history" flush>
      {!payments.length ? <Empty icon="card" title="No payments yet" /> : <div className="table-wrap inner" style={{ margin: 0 }}><table className="tbl">
        <thead><tr><th>Invoice</th><th>Plan</th>{full && <th>Method</th>}<th className="right">Amount</th><th>Status</th><th>Date</th><th /></tr></thead>
        <tbody>{payments.map((p) => (
          <tr key={p.id}>
            <td className="strong nowrap">{p.invoice_no || '—'}</td><td className="nowrap">{p.plan} · {durationLabel(p.months)}</td>{full && <td>{p.method}</td>}
            <td className="right num strong">{inr(p.amount)}</td>
            <td><Pill color={statusColor(p.status === 'Success' ? 'Paid' : p.status)}>{p.status === 'Success' ? 'Paid' : p.status}</Pill></td>
            <td className="nowrap">{date(p.created_at)}</td>
            <td>{p.invoice_no && <IconButton icon="download" label="View invoice" onClick={() => onInvoice(p.id)} />}</td>
          </tr>
        ))}</tbody>
      </table></div>}
    </Card>
  );
}
