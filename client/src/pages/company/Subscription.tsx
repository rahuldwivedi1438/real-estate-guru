// My subscription (PRD §6.13): plan, usage vs limits, autopay, pricing cards, invoices.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Page } from '../../layouts/Shell';
import { Banner, Button, Card, ConfirmDialog, Empty, ErrorState, Loading, PageHeader, Pill, Progress, Segmented, Toggle, useToast } from '../../components/ui';
import { Icon } from '../../components/Icon';
import { post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useFetch } from '../../lib/hooks';
import { date, inr, num } from '../../lib/format';
import { statusColor } from '../../lib/meta';
import { openInvoice } from './billing/invoice';

type Plan = { id: number; name: string; tagline: string; lead_limit: number; employee_limit: number; director_limit: number; features: Record<string, boolean>; discount_pct: number; discount_to: string | null;
  durations: number[]; pricing: Record<string, { list: number; pct: number; price: number; discount: number }>; isCurrent: boolean; isLower: boolean };
const DUR_LABEL: Record<number, string> = { 1: '1 month', 2: '2 months', 3: '3 months', 6: '6 months', 12: '1 year', 24: '2 years' };
const FEATURE_LABEL: Record<string, string> = { finance: 'Client finance module', whatsapp: 'WhatsApp integration', exports: 'Lead import / export', import: 'CSV / Excel import', scheduledExports: 'Scheduled backups' };

export default function Subscription() {
  const { user, refresh } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const { data, loading, error, reload } = useFetch<any>('/subscription');
  const [dur, setDur] = useState<number>(12);
  const [autopayOff, setAutopayOff] = useState(false);
  if (loading && !data) return <Page><Loading /></Page>;
  if (error) return <Page><ErrorState message={error} onRetry={reload} /></Page>;
  const s = data.subscription; const plans: Plan[] = data.plans; const canManage = data.canManage;
  const allDur = [...new Set(plans.flatMap((p) => p.durations))].filter((d) => plans.some((p) => p.pricing[d]?.list > 0)).sort((a, b) => a - b);
  const maxPct = Math.max(0, ...plans.map((p) => p.pricing[dur]?.pct || 0));

  async function setAutopay(on: boolean) {
    try { await post('/subscription/autopay', { on }); toast.success(on ? 'Autopay turned on' : 'Autopay cancelled — renew manually before expiry'); reload(); refresh(); }
    catch (e: any) { toast.error(e.message); }
  }
  const usage: [string, number, number][] = [['Leads', s.usage.leads, s.limits.leads], ['Employees', s.usage.employees, s.limits.employees], ['Directors', s.usage.directors, s.limits.directors]];
  const stateLabel = s.state === 'active' ? 'Active' : s.state === 'grace' ? 'Grace period' : 'Expired';
  return (
    <Page>
      <PageHeader title="Subscription & billing" crumbs={[{ label: user?.company?.name || 'Company' }, { label: 'Subscription' }]} lede="Plans are exclusive of 18% GST; downgrades are not allowed" />
      {s.state === 'grace' && <Banner tone="warn" icon="alert">Your plan expired on {date(s.expiry)}. You have read-only access until {date(s.graceEnds)} — renew now to keep working.</Banner>}
      {s.state === 'expired' && <Banner tone="danger" icon="alert">Your plan and grace period have ended. Renew or upgrade to restore access for your team.</Banner>}
      {usage.some(([, u, l]) => l && u / l >= 0.9) && <Banner tone="warn">You are close to a plan limit. At 100% your team cannot add more records of that type until you upgrade.</Banner>}

      <div className="grid g12" style={{ alignItems: 'stretch' }}>
        <section className="hero-card col gap12">
          <div className="row between wrap">
            <div className="row"><span style={{ fontFamily: 'var(--font-display)', fontSize: 26, fontWeight: 800, color: '#fff' }}>{s.plan?.name || 'No plan'}</span><span className="pill" style={{ background: '#fff', color: 'var(--primary)' }}>{stateLabel}</span></div>
            <span className="small" style={{ color: '#fff' }}>{s.autopay ? `Autopay on${data.lastMethod ? ` · ${data.lastMethod}` : ''}` : 'Autopay off'}</span>
          </div>
          <div style={{ color: '#EEF0FF' }}>
            {s.plan?.name} · {DUR_LABEL[s.months] || `${s.months} months`}<br />
            {s.state === 'active' ? <>{s.autopay ? 'Renews' : 'Expires'} {date(s.expiry)} · <b style={{ color: '#fff' }}>{s.daysLeft} days left</b></> : <>Expired {date(s.expiry)}</>}
          </div>
          {canManage && (
            <div className="row between" style={{ background: 'rgba(255,255,255,.14)', borderRadius: 12, padding: '10px 12px' }}>
              <div><div style={{ color: '#fff', fontWeight: 600 }}>Autopay</div><div className="small" style={{ color: '#E4E8FF' }}>UPI AutoPay / card mandate · pre-debit notice 24 h before · cancel any time</div></div>
              <Toggle checked={s.autopay} label="Autopay" onChange={(v) => (v ? setAutopay(true) : setAutopayOff(true))} />
            </div>
          )}
        </section>
        <Card title="Usage vs plan limits">
          <div className="col gap16">
            {usage.map(([label, u, l]) => {
              const pct = l ? Math.round((u / l) * 100) : 0;
              return (
                <div key={label} className="col gap4">
                  <div className="row between"><span className="strong">{label}</span><span className="num slate">{num(u)} / {num(l)} <span className="muted">({pct}%)</span></span></div>
                  <Progress value={u} max={l} />
                  {pct >= 100 ? <span className="small" style={{ color: 'var(--danger)' }}>Limit reached — upgrade to add more {label.toLowerCase()}.</span> : pct >= 90 ? <span className="small" style={{ color: 'var(--warning)' }}>Over 90% used</span> : null}
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      <Card>
        <div className="col gap16">
          <div className="row between wrap">
            <div>
              <h2 style={{ fontSize: 22, fontWeight: 800 }}>Choose the perfect <span className="accent">plan</span> for your business</h2>
              <div className="row wrap slate small mt8" style={{ gap: 16 }}>
                {['Upgrade any time', 'Pro-rata credit', 'Secure payment'].map((x) => <span key={x} className="row gap4"><Icon name="checkCircle" size={15} />{x}</span>)}
              </div>
            </div>
            <Segmented value={String(dur)} onChange={(v) => setDur(Number(v))} label="Duration"
              options={allDur.map((d) => ({ value: String(d), label: <>{DUR_LABEL[d] || `${d} months`}{d === dur && maxPct ? <span className="discount-badge" style={{ marginLeft: 6 }}>Save {maxPct}%</span> : null}</> }))} />
          </div>
          <div className="grid" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(230px, 1fr))` }}>
            {plans.filter((p) => p.pricing[dur] || p.isCurrent).map((p) => {
              const pr = p.pricing[dur]; const popular = p.tagline?.toLowerCase().includes('popular');
              const label = p.isCurrent ? `Renew ${p.name}` : p.isLower ? 'Downgrade not allowed' : s.plan ? `Upgrade to ${p.name}` : `Subscribe to ${p.name}`;
              return (
                <div key={p.id} className={`price-card ${popular ? 'popular' : ''}`}>
                  {popular && <span className="ribbon">Most popular</span>}
                  <div className="row between"><b style={{ fontFamily: 'var(--font-display)', fontSize: 18 }}>{p.name}</b>{p.isCurrent ? <Pill color="violet">Current plan</Pill> : <span className="small muted">{p.tagline}</span>}</div>
                  {pr ? (
                    <div>
                      {pr.pct > 0 && <div className="row gap4"><span className="discount-badge">{pr.pct}% OFF</span><span className="strike">{inr(pr.list)}</span></div>}
                      <div className="big num" style={{ color: pr.pct ? 'var(--primary)' : undefined }}>{pr.price === 0 ? 'Free' : inr(pr.price)}</div>
                      <div className="small muted">{DUR_LABEL[dur]}{pr.price ? ' · + 18% GST' : ''}{pr.pct && p.discount_to ? ` · offer till ${date(p.discount_to)}` : ''}</div>
                    </div>
                  ) : <div className="small muted">Not offered for {DUR_LABEL[dur]}</div>}
                  <Button variant={p.isLower ? 'secondary' : popular || p.isCurrent ? 'primary' : 'secondary'} block disabled={!canManage || p.isLower || !pr}
                    title={p.isLower ? 'Downgrade not allowed — you can renew or upgrade' : undefined}
                    onClick={() => nav(`/subscription/checkout?plan=${p.id}&months=${dur}`)}>{label}</Button>
                  <ul>
                    <li><Icon name="check" size={15} />{num(p.lead_limit)} leads</li>
                    <li><Icon name="check" size={15} />{num(p.employee_limit)} employees</li>
                    <li><Icon name="check" size={15} />{num(p.director_limit)} directors</li>
                    {Object.entries(p.features).filter(([, v]) => v).map(([k]) => <li key={k}><Icon name="check" size={15} />{FEATURE_LABEL[k] || k}</li>)}
                  </ul>
                </div>
              );
            })}
          </div>
          {!canManage && <span className="small muted">Only Admin and Director can change the plan.</span>}
        </div>
      </Card>

      <Card title="Invoices" sub="GST tax invoices for every successful payment" flush>
        {!data.invoices.length ? <Empty icon="receipt" title="No payments yet" /> : (
          <div className="table-wrap" style={{ border: 'none', boxShadow: 'none', borderRadius: 0 }}>
            <table className="tbl">
              <thead><tr><th>Invoice</th><th>Plan</th><th>Amount</th><th>Date</th><th>Method</th><th>Status</th><th aria-label="Actions" /></tr></thead>
              <tbody>{data.invoices.map((i: any) => (
                <tr key={i.id}>
                  <td className="cell-main">{i.invoice_no || '—'}</td><td>{i.plan} · {DUR_LABEL[i.months] || `${i.months} m`}</td>
                  <td className="num">{inr(i.amount)}</td><td className="nowrap">{date(i.created_at)}</td><td>{i.method}</td>
                  <td><Pill color={statusColor(i.status === 'Success' ? 'Paid' : i.status)}>{i.status === 'Success' ? 'Paid' : i.status}</Pill></td>
                  <td className="actions">{i.status === 'Success' && i.invoice_no && <Button size="sm" icon="download" onClick={() => openInvoice(i.id).catch((e) => toast.error(e.message))}>Download</Button>}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Card>
      <ConfirmDialog open={autopayOff} onClose={() => setAutopayOff(false)} title="Cancel autopay?" confirmLabel="Cancel autopay" danger
        message={`Your plan will not renew automatically. Renew manually before ${date(s.expiry)} to avoid read-only access.`} onConfirm={() => setAutopay(false)} />
    </Page>
  );
}
