// Project details (design: ad-project-detail): overview, units & inventory, media & links, mapped leads and clients, sales summary.
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Icon } from '../../components/Icon';
import { HBars } from '../../components/charts';
import {
  Banner, Button, Card, Chip, ConfirmDialog, Empty, ErrorState, KV, Kpi, Loading, Modal, PageHeader, Person, Pill, SelectInput, Tabs, TextInput, Toggle, useToast,
} from '../../components/ui';
import { Page } from '../../layouts/Shell';
import { del, post, put } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { date, followUp, inr, inrShort, num } from '../../lib/format';
import { useFetch } from '../../lib/hooks';
import { statusColor, useMeta } from '../../lib/meta';
import { projectShareText } from './Projects';
import { ProjectFormModal, type Project } from './projects/ProjectFormModal';
import './leads/leads.css';

type Unit = { id: number; code: string; type: string | null; area: string | null; price: number | null; status: string };
type Detail = {
  project: Project; units: Unit[]; leadCount: number;
  leads: { id: number; name: string; mobile: string; status: string; priority: string; next_followup: string | null; assignee_name: string | null }[];
  clients: { id: number; name: string; mobile: string; unit_label: string; deal_value: number; status: string; assignee_name: string | null }[];
  summary: { units: Record<string, number>; unitTotal: number; mappedLeads: number; clients: number; bookedValue: number; leadStatus: { label: string; value: number }[] };
};
const UNIT_STATUSES = ['Available', 'On hold', 'Booked', 'Sold'];

export default function ProjectDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { can } = useAuth();
  const { meta, reloadMeta } = useMeta();
  const { data, error, loading, reload } = useFetch<Detail>(`/projects/${id}`);
  const [tab, setTab] = useState<'overview' | 'units' | 'leads' | 'clients'>('overview');
  const [edit, setEdit] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false); const [newStatus, setNewStatus] = useState('');
  const [delOpen, setDelOpen] = useState(false);
  const [unitFilter, setUnitFilter] = useState('');
  const [unitModal, setUnitModal] = useState<Unit | 'new' | 'bulk' | null>(null);

  if (error) return <Page><ErrorState message={error} onRetry={reload} /></Page>;
  if (!data) return <Page>{loading && <Loading />}</Page>;
  const { project: p, units, summary } = data;
  const canEdit = can('projects', 'edit');
  const plots = p.property_types.every((t) => ['Plot', 'Farmhouse'].includes(t));
  const mappable = ['Open for sale', 'Pre-launch'].includes(p.status);

  async function toggleShare(kind: 'media' | 'links', i: number, v: boolean) {
    const list = (p[kind] as any[]).map((x, j) => (j === i ? { ...x, shareable: v } : x));
    try { await put(`/projects/${p.id}`, { [kind]: list }); reload(); } catch (e: any) { toast.error(e.message); }
  }
  const byType = (t: string) => units.filter((u) => (u.type || '') === t);
  const unitTypeRows = p.unit_types.map((ut) => ({ ...ut, n: Object.fromEntries(UNIT_STATUSES.map((s) => [s, byType(ut.type).filter((u) => u.status === s).length])) }));
  const shownUnits = units.filter((u) => !unitFilter || u.status === unitFilter);

  return (
    <Page>
      <PageHeader title="Project details" crumbs={[{ label: 'Projects', to: '/projects' }, { label: p.name }]} />
      {!mappable && <Banner tone="warn">This project is {p.status}. New leads can be mapped only to Open for sale and Pre-launch projects.</Banner>}
      <Card>
        <div className="lead-hero">
          <span className="kpi-icon" style={{ width: 56, height: 56, borderRadius: 16, background: 'var(--hero)', color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="building" size={26} /></span>
          <div className="col gap4" style={{ minWidth: 0 }}>
            <div className="row wrap gap4"><Pill color={statusColor(p.status)}>{p.status}</Pill>{p.property_types.map((t) => <Pill key={t} color="gray" dot={false}>{t}</Pill>)}{p.rera && <Pill color="indigo" dot={false}>RERA {p.rera}</Pill>}</div>
            <div className="lh-name">{p.name}</div>
            <div className="small slate">{[...new Set([p.location, p.city].filter(Boolean))].join(', ') || p.address}{p.developer && ` · by ${p.developer}`}{p.possession_date && ` · Possession ${date(p.possession_date)}`}</div>
          </div>
          <div className="hero-actions">
            {can('projects', 'share') && <Button icon="share" onClick={() => { const t = projectShareText(p); if (navigator.share) navigator.share({ text: t }).catch(() => {}); else window.open(`https://wa.me/?text=${encodeURIComponent(t)}`, '_blank'); }}>Share</Button>}
            {canEdit && <Button icon="statusUpdate" onClick={() => { setNewStatus(p.status); setStatusOpen(true); }}>Change status</Button>}
            {canEdit && <Button variant="primary" icon="edit" onClick={() => setEdit(true)}>Edit project</Button>}
          </div>
        </div>
      </Card>

      <div className="grid g4">
        <Kpi label="Units" value={num(summary.unitTotal || p.total_units || 0)} hint={`${num(summary.units.Available)} available`} icon="building" />
        <Kpi label="Booked / sold" value={`${num(summary.units.Booked)} / ${num(summary.units.Sold)}`} hint={`${num(summary.clients)} active clients`} icon="usercheck" tone="green" />
        <Kpi label="Booked value" value={inrShort(summary.bookedValue)} hint="Deal value of active bookings" icon="rupee" tone="amber" />
        <Kpi label="Mapped leads" value={num(summary.mappedLeads)} hint="In your data scope" icon="target" tone="blue" />
      </div>

      <Tabs value={tab} onChange={setTab} options={[
        { value: 'overview', label: 'Overview' }, { value: 'units', label: `Units & inventory (${units.length})` },
        { value: 'leads', label: `Mapped leads (${data.leadCount})` }, { value: 'clients', label: `Clients (${data.clients.length})` },
      ]} />

      {tab === 'overview' && (
        <div className="grid g21" style={{ alignItems: 'start' }}>
          <div className="col gap16">
            <Card title="Project details">
              <KV items={[
                ['Total land area', p.land_area || '—'],
                ...(plots ? [['Plot sizes', p.plot_sizes || '—'] as [string, string], ['Total plots', num(p.total_units || 0)] as [string, string]]
                  : [['Towers', p.towers ?? '—'] as [string, React.ReactNode], ['Floors per tower', p.floors ?? '—'] as [string, React.ReactNode], ['Total units', num(p.total_units || 0)] as [string, string]]),
                ['Unit types', p.unit_types.map((u) => u.type).join(' · ') || '—'],
                ['Price range', p.price_from ? `${inrShort(p.price_from)}${p.price_to ? ` – ${inrShort(p.price_to).replace('₹ ', '')}` : ''}` : '—'],
                ['Possession', date(p.possession_date)], ['Address', p.address || '—'],
                ['Map', p.map_url ? <a key="m" href={p.map_url} target="_blank" rel="noreferrer">Open in Google Maps</a> : '—'],
              ]} />
              {p.description && <p className="slate" style={{ marginBottom: 0 }}>{p.description}</p>}
            </Card>
            <Card title="Units & inventory" sub="Counts from the unit inventory">
              {unitTypeRows.length ? (
                <div className="table-wrap inner"><table className="tbl">
                  <thead><tr><th>Unit type</th><th>Carpet area</th><th>Price range</th><th>Available</th><th>Booked</th><th>Sold</th></tr></thead>
                  <tbody>{unitTypeRows.map((u) => <tr key={u.type}><td className="cell-main">{u.type}</td><td>{u.carpet ? `${u.carpet} sq ft` : '—'}</td><td className="nowrap">{u.price || '—'}</td><td className="num">{u.n.Available}</td><td className="num">{u.n.Booked}</td><td className="num">{u.n.Sold}</td></tr>)}</tbody>
                </table></div>
              ) : <Empty icon="building" title="No unit types yet" />}
            </Card>
            <Card title="Amenities">
              {p.amenities.length ? <div className="row wrap">{p.amenities.map((a) => <span key={a} className="pill violet">{a}</span>)}</div> : <span className="muted">None added</span>}
            </Card>
          </div>
          <div className="col gap16">
            <Card title="Sales summary">
              <div className="col gap12">
                <div className="row between"><span className="slate">Sold</span><b>{num(summary.units.Sold)} / {num(summary.unitTotal)}</b></div>
                <div className="row between"><span className="slate">Booked (token)</span><b>{num(summary.units.Booked)}</b></div>
                <div className="row between"><span className="slate">Mapped leads</span><b>{num(summary.mappedLeads)}</b></div>
                {summary.leadStatus.length > 0 && <><div className="small strong slate mt8">Mapped leads by status</div><HBars data={summary.leadStatus.sort((a, b) => b.value - a.value)} /></>}
              </div>
            </Card>
            <Card title="Links & documents" sub="Toggle = shareable with leads">
              {!p.media.length && !p.links.length ? <span className="muted">No documents or links yet.</span> : (
                <div className="list">
                  {p.links.map((l, i) => (
                    <div key={`l${i}`} className="list-item"><Icon name="link" size={16} /><a className="grow" href={l.url} target="_blank" rel="noreferrer" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{l.label}</a>
                      <Toggle label={`Shareable: ${l.label}`} checked={l.shareable !== false} disabled={!canEdit} onChange={(v) => toggleShare('links', i, v)} /></div>
                  ))}
                  {p.media.map((m, i) => (
                    <div key={`m${i}`} className="list-item"><Icon name="file" size={16} /><a className="grow" href={m.url} target="_blank" rel="noreferrer"><b>{m.kind}</b> <span className="small muted">{m.name}</span></a>
                      <Toggle label={`Shareable: ${m.name}`} checked={m.shareable} disabled={!canEdit} onChange={(v) => toggleShare('media', i, v)} /></div>
                  ))}
                </div>
              )}
            </Card>
            {can('projects', 'delete') && <Button variant="danger-outline" size="sm" icon="trash" onClick={() => setDelOpen(true)}>Delete project</Button>}
          </div>
        </div>
      )}

      {tab === 'units' && (
        <Card title="Unit inventory" sub="Booked and sold units cannot be double-booked"
          actions={canEdit ? <><Button size="sm" icon="plus" onClick={() => setUnitModal('new')}>Add unit</Button><Button size="sm" icon="grid" onClick={() => setUnitModal('bulk')}>Generate units</Button></> : undefined}>
          <div className="row wrap mb8">
            <Chip active={!unitFilter} onClick={() => setUnitFilter('')} count={units.length}>All</Chip>
            {UNIT_STATUSES.map((s) => <Chip key={s} active={unitFilter === s} onClick={() => setUnitFilter(s)} count={summary.units[s] || 0}>{s}</Chip>)}
          </div>
          {!shownUnits.length ? <Empty icon="building" title="No units here" action={canEdit ? <Button size="sm" variant="primary" onClick={() => setUnitModal('bulk')}>Generate units</Button> : undefined}>Generate {plots ? 'plot numbers' : 'flat numbers'} to track availability.</Empty> : (
            <div className="unit-grid mt8">
              {shownUnits.map((u) => (
                <button key={u.id} type="button" className={`unit-tile ${u.status.replace(' ', ' ')}${u.status === 'On hold' ? ' hold' : ''}`} onClick={() => canEdit && setUnitModal(u)} disabled={!canEdit} title={`${u.code} · ${u.status}`}>
                  <b>{u.code}</b><span className="muted">{u.type || '—'}</span><span>{u.price ? inrShort(u.price) : ''}</span><span className="muted">{u.status}</span>
                </button>
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === 'leads' && (
        <div className="table-wrap">
          <table className="tbl">
            <thead><tr><th>Lead</th><th>Status</th><th>Priority</th><th>Assignee</th><th>Next follow-up</th></tr></thead>
            <tbody>{data.leads.map((l) => (
              <tr key={l.id}><td><Person name={l.name || l.mobile} sub={l.mobile} to={`/leads/${l.id}`} /></td><td><Pill color={statusColor(l.status, meta?.settings)}>{l.status}</Pill></td>
                <td><Pill color={statusColor(l.priority)}>{l.priority}</Pill></td><td>{l.assignee_name || <span className="muted">Unassigned</span>}</td><td className="nowrap">{followUp(l.next_followup)}</td></tr>
            ))}</tbody>
          </table>
          {!data.leads.length && <Empty icon="target" title="No leads mapped yet" />}
          {data.leadCount > data.leads.length && <div className="pager"><span>Showing 50 most recent of {num(data.leadCount)}</span><Link to={`/leads?project=${p.id}`}>Open in Leads</Link></div>}
        </div>
      )}

      {tab === 'clients' && (
        <div className="table-wrap">
          <table className="tbl">
            <thead><tr><th>Client</th><th>Unit</th><th>Deal value</th><th>Status</th><th>Assignee</th></tr></thead>
            <tbody>{data.clients.map((c) => (
              <tr key={c.id}><td><Person name={c.name} sub={c.mobile} to={can('clients') ? `/clients/${c.id}` : undefined} /></td><td>{c.unit_label || '—'}</td><td className="num">{inr(c.deal_value)}</td>
                <td><Pill color={statusColor(c.status)}>{c.status}</Pill></td><td>{c.assignee_name || '—'}</td></tr>
            ))}</tbody>
          </table>
          {!data.clients.length && <Empty icon="usercheck" title="No clients in this project yet" />}
        </div>
      )}

      <ProjectFormModal open={edit} project={p} onClose={() => setEdit(false)} onSaved={reload} />
      <Modal open={statusOpen} onClose={() => setStatusOpen(false)} title="Change project status" size="sm"
        footer={<><Button onClick={() => setStatusOpen(false)}>Cancel</Button><Button variant="primary" onClick={async () => {
          try { await post(`/projects/${p.id}/status`, { status: newStatus }); toast.success('Status updated'); setStatusOpen(false); reload(); reloadMeta(); } catch (e: any) { toast.error(e.message); }
        }}>Save</Button></>}>
        <SelectInput label="Status" value={newStatus} options={meta?.settings.projectStatuses || []} onChange={(e) => setNewStatus(e.target.value)} />
      </Modal>
      {unitModal && <UnitModal projectId={p.id} unit={unitModal} plots={plots} unitTypes={p.unit_types.map((u) => u.type)} onClose={() => setUnitModal(null)} onDone={reload} />}
      <ConfirmDialog open={delOpen} onClose={() => setDelOpen(false)} danger title={`Delete ${p.name}?`} confirmLabel="Delete"
        message="The project moves to the Recycle Bin for 30 days. Projects with active bookings cannot be deleted."
        onConfirm={async () => { await del(`/projects/${p.id}`); toast.success('Project deleted'); reloadMeta(); nav('/projects'); }} />
    </Page>
  );
}

function UnitModal({ projectId, unit, plots, unitTypes, onClose, onDone }: { projectId: number; unit: Unit | 'new' | 'bulk'; plots: boolean; unitTypes: string[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const isBulk = unit === 'bulk'; const isNew = unit === 'new';
  const u = typeof unit === 'object' ? unit : null;
  const [f, setF] = useState({ code: u?.code || '', type: u?.type || unitTypes[0] || '', area: u?.area || '', price: u?.price ? String(u.price) : '', status: u?.status || 'Available', prefix: plots ? 'Plot ' : 'A-', from: '101', to: '110' });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const locked = !!u && ['Booked', 'Sold'].includes(u.status);
  async function save() {
    setBusy(true); setErr(null);
    try {
      if (isBulk) { const r = await post(`/projects/${projectId}/units`, { prefix: f.prefix, from: Number(f.from), to: Number(f.to), type: f.type, area: f.area, price: f.price }); toast.success(`${r.created} units created${r.skipped ? `, ${r.skipped} already existed` : ''}`); }
      else if (isNew) { await post(`/projects/${projectId}/units`, { code: f.code, type: f.type, area: f.area, price: f.price }); toast.success('Unit added'); }
      else { await put(`/projects/units/${u!.id}`, { code: f.code, type: f.type, area: f.area, price: f.price, status: f.status }); toast.success('Unit updated'); }
      onDone(); onClose();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  async function remove() {
    try { await del(`/projects/units/${u!.id}`); toast.success('Unit deleted'); onDone(); onClose(); } catch (e: any) { setErr(e.message); }
  }
  return (
    <Modal open onClose={onClose} title={isBulk ? `Generate ${plots ? 'plots' : 'units'}` : isNew ? 'Add unit' : `Unit ${u!.code}`} size="sm"
      footLeft={u && !locked ? <button type="button" className="btn btn-ghost btn-sm" style={{ color: '#B91C1C' }} onClick={remove}>Delete unit</button> : undefined}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={save}>{isBulk ? 'Generate' : 'Save'}</Button></>}>
      <div className="form-grid two">
        {isBulk ? <>
          <TextInput label="Prefix" value={f.prefix} onChange={(e) => set('prefix', e.target.value)} hint={`e.g. ${f.prefix}${f.from}`} />
          <div />
          <TextInput label="From number" type="number" value={f.from} onChange={(e) => set('from', e.target.value)} />
          <TextInput label="To number" type="number" value={f.to} onChange={(e) => set('to', e.target.value)} />
        </> : <TextInput label={plots ? 'Plot number' : 'Unit number'} required span="all" value={f.code} onChange={(e) => set('code', e.target.value)} />}
        <Field2 label="Unit type"><input className="input" list="pd-unit-types" value={f.type} onChange={(e) => set('type', e.target.value)} /><datalist id="pd-unit-types">{unitTypes.map((t) => <option key={t} value={t} />)}</datalist></Field2>
        <TextInput label="Area" placeholder="e.g. 1,800 sq ft" value={f.area} onChange={(e) => set('area', e.target.value)} />
        <TextInput label="Price (₹)" type="number" span="all" value={f.price} onChange={(e) => set('price', e.target.value)} hint={f.price ? inr(Number(f.price)) : undefined} />
        {u && <SelectInput label="Status" span="all" value={f.status} options={UNIT_STATUSES} onChange={(e) => set('status', e.target.value)}
          hint={locked ? 'Booked units are released by cancelling the booking on the client page' : 'Booked is set automatically when a token is received'} />}
      </div>
      {err && <Banner tone="danger">{err}</Banner>}
    </Modal>
  );
}
function Field2({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="field">{label}{children}</label>;
}
