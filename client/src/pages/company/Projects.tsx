// Projects (sites) list — cards or table (design: ad-projects).
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Icon } from '../../components/Icon';
import { Button, Card, Chip, ConfirmDialog, Empty, ErrorState, IconButton, Loading, Menu, Modal, PageHeader, Pill, SearchInput, Segmented, SelectInput, useToast } from '../../components/ui';
import { Page } from '../../layouts/Shell';
import { del, download, post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { date, inrShort, num } from '../../lib/format';
import { useDebounced, useFetch } from '../../lib/hooks';
import { statusColor, useMeta } from '../../lib/meta';
import { ProjectFormModal, type Project } from './projects/ProjectFormModal';
import './leads/leads.css';

type Row = Project & { units: { Available: number; 'On hold': number; Booked: number; Sold: number; total: number }; leadCount: number };
type Res = { items: Row[]; statusCounts: Record<string, number>; total: number; facets: { cities: string[]; developers: string[] } };

export function projectShareText(p: Project) {
  const parts = [`*${p.name}*${p.location || p.city ? ` — ${p.location || p.city}` : ''}`];
  if (p.shareable?.rera !== false && p.rera) parts.push(`RERA ${p.rera}`);
  if (p.shareable?.price !== false && p.unit_types.length) parts.push(p.unit_types.map((u) => `${u.type}: ${u.price}`).join(' · '));
  if (p.shareable?.address !== false && p.address) parts.push(`${p.address}${p.map_url ? ` ${p.map_url}` : ''}`);
  for (const m of p.media.filter((x) => x.shareable)) parts.push(`${m.kind}: ${m.url.startsWith('/') ? window.location.origin + m.url : m.url}`);
  for (const l of p.links.filter((x) => x.shareable !== false)) parts.push(`${l.label}: ${l.url}`);
  return parts.join('\n');
}

export function InventoryBar({ u }: { u: Row['units'] }) {
  const t = u.total || 1;
  return (
    <div>
      <div className="inv-bar" aria-hidden>
        <span style={{ width: `${(u.Sold / t) * 100}%`, background: '#1E3A8A' }} /><span style={{ width: `${(u.Booked / t) * 100}%`, background: '#6A3BF0' }} />
        <span style={{ width: `${(u['On hold'] / t) * 100}%`, background: '#D97706' }} /><span style={{ width: `${(u.Available / t) * 100}%`, background: '#16A34A' }} />
      </div>
      <div className="row wrap small muted mt8" style={{ gap: 10 }}>
        <span>{num(u.Available)} available</span><span>{num(u.Booked)} booked</span><span>{num(u.Sold)} sold</span>{u['On hold'] > 0 && <span>{num(u['On hold'])} on hold</span>}
      </div>
    </div>
  );
}

export default function Projects() {
  const { can, user } = useAuth();
  const { meta, reloadMeta } = useMeta();
  const toast = useToast();
  const nav = useNavigate();
  const [status, setStatus] = useState(''); const [type, setType] = useState(''); const [city, setCity] = useState(''); const [developer, setDeveloper] = useState('');
  const [q, setQ] = useState(''); const dq = useDebounced(q);
  const [view, setView] = useState<'cards' | 'table'>(() => (typeof window !== 'undefined' && window.innerWidth < 860 ? 'cards' : 'cards'));
  const query = { q: dq, status, type, city, developer };
  const { data, error, loading, reload } = useFetch<Res>('/projects', query);
  const [form, setForm] = useState<{ project?: Project | null } | null>(null);
  const [statusFor, setStatusFor] = useState<Row | null>(null);
  const [newStatus, setNewStatus] = useState('');
  const [delFor, setDelFor] = useState<Row | null>(null);
  const statuses = meta?.settings.projectStatuses || [];
  const counts = data?.statusCounts || {};
  const filtersOn = !!(type || city || developer);

  const menu = (p: Row) => (can('projects', 'edit') || can('projects', 'delete')) && (
    <Menu trigger={(o) => <IconButton icon="more" label="More actions" onClick={o} />}>
      {(close) => (<>
        {can('projects', 'edit') && <button type="button" onClick={() => { close(); setForm({ project: p }); }}><Icon name="edit" size={16} />Edit project</button>}
        {can('projects', 'edit') && <button type="button" onClick={() => { close(); setNewStatus(p.status); setStatusFor(p); }}><Icon name="statusUpdate" size={16} />Change status</button>}
        {can('projects', 'delete') && <button type="button" style={{ color: '#B91C1C' }} onClick={() => { close(); setDelFor(p); }}><Icon name="trash" size={16} />Delete</button>}
      </>)}
    </Menu>
  );
  const share = (p: Row) => {
    const text = projectShareText(p);
    if (navigator.share) navigator.share({ text }).catch(() => {});
    else window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  };
  const sizeLine = (p: Row) => {
    const plots = p.property_types.every((t) => ['Plot', 'Farmhouse'].includes(t));
    return [p.developer, !plots && p.towers ? `${p.towers} tower${p.towers > 1 ? 's' : ''}` : null, p.total_units ? `${num(p.total_units)} ${plots ? 'plots' : 'units'}` : null, p.rera ? `RERA ${p.rera}` : 'RERA —'].filter(Boolean).join(' · ');
  };
  const items = useMemo(() => data?.items || [], [data]);

  return (
    <Page>
      <PageHeader title="Projects" crumbs={[{ label: user?.company?.name || 'Company' }, { label: 'Projects' }]}
        lede="Sites you sell; only Pre-launch and Open for sale projects can be mapped to leads"
        actions={<>
          {can('projects', 'export') && <Button icon="export" className="hide-mobile" onClick={() => download('/projects/export', query, 'projects.csv').catch((e) => toast.error(e.message))}>Export</Button>}
          {can('projects', 'add') && <Button variant="primary" icon="plus" onClick={() => setForm({ project: null })}>Add project</Button>}
        </>} />
      <div className="quick-tabs">
        <Chip active={!status} onClick={() => setStatus('')} count={data?.total}>All</Chip>
        {statuses.map((s) => <Chip key={s} active={status === s} onClick={() => setStatus(s)} count={counts[s] || 0}>{s}</Chip>)}
      </div>
      <div className="filters-row">
        <SearchInput value={q} onChange={setQ} placeholder="Search projects, RERA, city" style={{ width: 260, maxWidth: '100%' }} />
        <select className="select compact" aria-label="Property type" value={type} onChange={(e) => setType(e.target.value)}><option value="">Property type</option>{(meta?.settings.propertyTypes || []).map((t) => <option key={t}>{t}</option>)}</select>
        <select className="select compact" aria-label="Location" value={city} onChange={(e) => setCity(e.target.value)}><option value="">Location</option>{(data?.facets.cities || []).map((t) => <option key={t}>{t}</option>)}</select>
        <select className="select compact" aria-label="Developer" value={developer} onChange={(e) => setDeveloper(e.target.value)}><option value="">Developer</option>{(data?.facets.developers || []).map((t) => <option key={t}>{t}</option>)}</select>
        {filtersOn && <Button variant="ghost" size="sm" onClick={() => { setType(''); setCity(''); setDeveloper(''); }}>Clear filters</Button>}
        <div className="grow" />
        <Segmented value={view} onChange={setView} options={[{ value: 'cards', label: 'Cards' }, { value: 'table', label: 'Table' }]} label="View" />
      </div>

      {error ? <ErrorState message={error} onRetry={reload} /> : !data ? <Loading /> : !items.length ? (
        <Card><Empty icon="building" title="No projects found" action={can('projects', 'add') ? <Button variant="primary" icon="plus" onClick={() => setForm({ project: null })}>Add project</Button> : undefined}>Add your first site to start mapping leads to it.</Empty></Card>
      ) : view === 'cards' ? (
        <div className="proj-cards" style={{ opacity: loading ? 0.6 : 1 }}>
          {items.map((p) => (
            <Card key={p.id} className="proj-card">
              <div className="pc-cover">
                <Pill color={statusColor(p.status)}>{p.status}</Pill>
                {p.property_types.map((t) => <span key={t} className="pill" style={{ background: 'rgba(255,255,255,.85)' }}>{t}</span>)}
              </div>
              <div>
                <Link to={`/projects/${p.id}`} className="pc-name">{p.name}</Link>
                <div className="slate small"><Icon name="pin" size={13} /> {[...new Set([p.location, p.city].filter(Boolean))].join(', ') || p.address || '—'}</div>
                <div className="small muted mt8">{sizeLine(p)}</div>
              </div>
              <div className="row between small"><span className="slate">{p.unit_types.map((u) => u.type).join(' · ') || '—'}</span><b>{p.price_from ? `${inrShort(p.price_from)}${p.price_to ? ` – ${inrShort(p.price_to).replace('₹ ', '')}` : ''}` : ''}</b></div>
              {p.units.total > 0 ? <InventoryBar u={p.units} /> : <div className="small muted">No unit inventory yet</div>}
              <div className="row small muted"><Icon name="target" size={14} /> {num(p.leadCount)} mapped leads{p.possession_date && <> · Possession {date(p.possession_date)}</>}</div>
              <div className="row" style={{ marginTop: 'auto' }}>
                <Button size="sm" variant="primary" to={`/projects/${p.id}`}>View</Button>
                {can('projects', 'share') && <Button size="sm" icon="share" onClick={() => share(p)}>Share</Button>}
                <div className="grow" />{menu(p)}
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <div className="table-wrap" style={{ opacity: loading ? 0.6 : 1 }}>
          <table className="tbl">
            <thead><tr><th>Project</th><th>Type</th><th>Status</th><th>Location</th><th>Developer</th><th>RERA</th><th>Units</th><th>Available</th><th>Leads</th><th>Possession</th><th /></tr></thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id} style={{ cursor: 'pointer' }} onClick={(e) => { if (!(e.target as HTMLElement).closest('button,a')) nav(`/projects/${p.id}`); }}>
                  <td><Link to={`/projects/${p.id}`} className="cell-main">{p.name}</Link></td>
                  <td>{p.property_types.join(', ')}</td>
                  <td><Pill color={statusColor(p.status)}>{p.status}</Pill></td>
                  <td>{p.location || p.city || '—'}</td><td>{p.developer || '—'}</td><td className="nowrap">{p.rera || '—'}</td>
                  <td className="num">{num(p.units.total || p.total_units || 0)}</td><td className="num">{num(p.units.Available)}</td><td className="num">{num(p.leadCount)}</td>
                  <td className="nowrap">{date(p.possession_date)}</td><td className="actions">{menu(p)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ProjectFormModal open={!!form} project={form?.project} onClose={() => setForm(null)} onSaved={(id) => { if (!form?.project) nav(`/projects/${id}`); else reload(); }} />
      <Modal open={!!statusFor} onClose={() => setStatusFor(null)} title={`Change status · ${statusFor?.name}`} size="sm"
        footer={<><Button onClick={() => setStatusFor(null)}>Cancel</Button><Button variant="primary" onClick={async () => {
          try { await post(`/projects/${statusFor!.id}/status`, { status: newStatus }); toast.success('Status updated'); setStatusFor(null); reload(); reloadMeta(); } catch (e: any) { toast.error(e.message); }
        }}>Save</Button></>}>
        <SelectInput label="Status" value={newStatus} options={statuses} onChange={(e) => setNewStatus(e.target.value)} hint="Leads can only be mapped to Open for sale and Pre-launch projects" />
      </Modal>
      <ConfirmDialog open={!!delFor} onClose={() => setDelFor(null)} danger title={`Delete ${delFor?.name}?`} confirmLabel="Delete"
        message="The project moves to the Recycle Bin for 30 days. Projects with active bookings cannot be deleted."
        onConfirm={async () => { await del(`/projects/${delFor!.id}`); toast.success('Project deleted'); reload(); reloadMeta(); }} />
    </Page>
  );
}
