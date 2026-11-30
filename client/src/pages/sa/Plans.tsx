// Subscription plans (PRD §5.4): pricing cards as customers see them + all plans table with status control.
import { useState } from 'react';
import { Page } from '../../layouts/Shell';
import { Button, Card, Chip, ConfirmDialog, Empty, ErrorState, IconButton, Loading, Menu, PageHeader, Pill, Segmented, useToast } from '../../components/ui';
import { Icon } from '../../components/Icon';
import { useFetch } from '../../lib/hooks';
import { post } from '../../lib/api';
import { date, inr, num } from '../../lib/format';
import { statusColor } from '../../lib/meta';
import { PlanFormModal, durationLabel, useSaCan } from './components';

const FEATURE_LABEL: Record<string, string> = { finance: 'Client finance module', scheduledExports: 'Scheduled backups', import: 'Lead import', exports: 'Lead / data export', whatsapp: 'WhatsApp integration', prioritySupport: 'Priority support' };

export default function SaPlans() {
  const can = useSaCan(); const toast = useToast();
  const { data, error, reload } = useFetch<any[]>('/sa/plans');
  const [dur, setDur] = useState('12');
  const [filter, setFilter] = useState('All');
  const [form, setForm] = useState<{ open: boolean; plan?: any }>({ open: false });
  const [stop, setStop] = useState<any>(null);

  async function clone(p: any) { try { const n = await post(`/sa/plans/${p.id}/clone`); toast.success(`Cloned as “${n.name}” (Draft)`); reload(); setForm({ open: true, plan: n }); } catch (e: any) { toast.error(e.message); } }
  async function setStatus(p: any, status: string) { try { await post(`/sa/plans/${p.id}/status`, { status }); toast.success(`${p.name} is now ${status}`); reload(); } catch (e: any) { toast.error(e.message); throw e; } }

  if (error) return <Page><ErrorState message={error} onRetry={reload} /></Page>;
  if (!data) return <Page><Loading /></Page>;
  const live = data.filter((p) => p.status === 'Live');
  const rows = filter === 'All' ? data : data.filter((p) => p.status === filter);
  const counts: Record<string, number> = { All: data.length }; for (const p of data) counts[p.status] = (counts[p.status] || 0) + 1;

  return (
    <Page>
      <PageHeader title="Subscription" accent="plans" lede="Customers see Live plans on their subscription page; discounted prices show struck-through list prices"
        actions={can('plans', 'add') && <Button variant="primary" icon="plus" onClick={() => setForm({ open: true })}>Create plan</Button>} />

      <div className="row between wrap">
        <b>Live plans · customer view</b>
        <Segmented value={dur} onChange={setDur} label="Duration" options={[{ value: '3', label: '3 months' }, { value: '6', label: '6 months' }, { value: '12', label: 'Yearly' }, { value: '24', label: '2 years' }]} />
      </div>
      <div className="grid g4">
        {live.map((p) => {
          const pr = p.pricing.find((x: any) => String(x.months) === dur) || p.pricing.find((x: any) => x.months === 12) || p.pricing[0];
          const others = p.pricing.filter((x: any) => x !== pr);
          return (
            <div key={p.id} className={`price-card ${p.tagline === 'Most popular' ? 'popular' : ''}`}>
              {p.tagline === 'Most popular' && <span className="ribbon">Most popular</span>}
              <div className="row between"><b style={{ fontFamily: 'var(--font-display)', fontSize: 18 }}>{p.name}</b>
                <span className="row gap4">{p.is_default ? <Pill color="sky" dot={false}>Default</Pill> : null}{pr?.pct > 0 && <span className="discount-badge">{pr.pct}% OFF</span>}</span></div>
              <div className="small slate">{p.tagline && p.tagline !== 'Most popular' ? p.tagline : ' '}</div>
              <div>
                {pr?.pct > 0 && <div className="strike">{inr(pr.list)}</div>}
                <div className="big">{!pr ? '—' : pr.price === 0 ? 'Free' : inr(pr.price)}</div>
                <div className="small muted">{pr ? durationLabel(pr.months) : ''}{p.gst_applicable && pr?.price ? ' · + 18% GST' : ''}</div>
                {others.length > 0 && <div className="small muted mt8">also {others.map((x: any) => `${durationLabel(x.months)} ${inr(x.price)}`).join(' · ')}</div>}
                {pr?.pct > 0 && p.discount_to && <div className="small" style={{ color: '#9A3412', marginTop: 4 }}>Offer till {date(p.discount_to)}</div>}
              </div>
              {can('plans', 'edit') && <div className="row"><Button size="sm" icon="edit" onClick={() => setForm({ open: true, plan: p })}>Edit plan</Button>{can('plans', 'add') && <Button size="sm" variant="ghost" icon="copy" onClick={() => clone(p)}>Clone</Button>}</div>}
              <ul>
                <li><Icon name="check" size={14} />{num(p.lead_limit)} leads</li>
                <li><Icon name="check" size={14} />{num(p.employee_limit)} employees</li>
                <li><Icon name="check" size={14} />{num(p.director_limit)} director{p.director_limit === 1 ? '' : 's'}</li>
                {Object.entries(p.features).filter(([, v]) => v).map(([k]) => <li key={k}><Icon name="check" size={14} />{FEATURE_LABEL[k] || k}</li>)}
                {p.is_default ? <li><Icon name="check" size={14} />Default plan on sign-up</li> : null}
              </ul>
            </div>
          );
        })}
        {!live.length && <Empty icon="tag" title="No Live plans" >Customers cannot subscribe until a plan is Live.</Empty>}
      </div>

      <Card title="All plans" flush actions={<div className="row wrap">{['All', 'Live', 'Draft', 'On hold', 'Stopped'].map((s) => <Chip key={s} active={filter === s} onClick={() => setFilter(s)} count={counts[s] || 0}>{s}</Chip>)}</div>}>
        {!rows.length ? <Empty icon="tag" title={`No ${filter.toLowerCase()} plans`} /> : <div className="table-wrap inner" style={{ margin: 0 }}><table className="tbl">
          <thead><tr><th>Plan</th><th>Type</th><th>Limits (leads · emp · dir)</th><th>Durations</th><th>Discount</th><th>Subscribers</th><th>Status</th><th /></tr></thead>
          <tbody>{rows.map((p) => (
            <tr key={p.id}>
              <td className="strong">{p.name}</td><td>{p.type}</td>
              <td className="num nowrap">{num(p.lead_limit)} · {num(p.employee_limit)} · {num(p.director_limit)}</td>
              <td className="nowrap">{p.pricing.map((x: any) => x.months).join(' · ')} m</td>
              <td className="nowrap">{p.discount_pct ? `${p.discount_pct}%${p.discount_to ? ` till ${date(p.discount_to)}` : ''}` : '—'}</td>
              <td className="num">{num(p.subscribers)}</td>
              <td><Pill color={statusColor(p.status)}>{p.status}</Pill></td>
              <td className="actions">
                {can('plans', 'edit') && <Menu trigger={(o) => <IconButton icon="more" label={`Actions for ${p.name}`} onClick={o} />}>
                  {(close) => <>
                    <button type="button" onClick={() => { close(); setForm({ open: true, plan: p }); }}><Icon name="edit" size={16} />Edit</button>
                    {can('plans', 'add') && <button type="button" onClick={() => { close(); clone(p); }}><Icon name="copy" size={16} />Clone</button>}
                    {['Live', 'Draft', 'On hold'].filter((s) => s !== p.status).map((s) => <button key={s} type="button" onClick={() => { close(); setStatus(p, s).catch(() => {}); }}><Icon name="statusUpdate" size={16} />Set {s}</button>)}
                    {p.status !== 'Stopped' && !p.is_default && <button type="button" style={{ color: '#B91C1C' }} onClick={() => { close(); setStop(p); }}><Icon name="x" size={16} />Stop plan</button>}
                  </>}
                </Menu>}
              </td>
            </tr>
          ))}</tbody>
        </table></div>}
      </Card>

      <PlanFormModal open={form.open} initial={form.plan} onClose={() => setForm({ open: false })} onSaved={reload} />
      <ConfirmDialog open={!!stop} onClose={() => setStop(null)} title={`Stop ${stop?.name}?`} danger confirmLabel="Stop plan"
        message={`New customers can no longer buy it. ${stop?.subscribers || 0} existing subscriber(s) keep the plan until expiry.`}
        onConfirm={() => setStatus(stop, 'Stopped')} />
    </Page>
  );
}
