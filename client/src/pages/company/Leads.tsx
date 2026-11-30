// Leads table — the core working screen (design: ad-leads, ex-leads, m-leads).
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Icon } from '../../components/Icon';
import {
  Avatar, Banner, Button, Chip, ConfirmDialog, Empty, ErrorState, IconButton, Loading, Menu, PageHeader, Pagination, Person, Pill, SearchInput, useToast,
} from '../../components/ui';
import { Page } from '../../layouts/Shell';
import { download, post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { budget, followUp, isOverdue, num, telHref, waHref } from '../../lib/format';
import { useDebounced, useFetch } from '../../lib/hooks';
import { statusColor, useMeta } from '../../lib/meta';
import { AssignModal, FollowupModal, LogActivityModal, MapProjectModal } from './leads/ActionModals';
import { ImportModal } from './leads/ImportModal';
import { LeadFormModal } from './leads/LeadFormModal';
import { ShareModal } from './leads/ShareModal';
import { StatusModal } from './leads/StatusModal';
import { CREATED_PRESETS, FilterMenu, PRIORITIES, type Lead } from './leads/shared';
import './leads/leads.css';

type ListRes = { items: Lead[]; total: number; page: number; pageSize: number; counts: Record<string, number>; hideAssignee: boolean };
const TABS = [
  { value: '', key: 'all', label: 'All' }, { value: 'today', key: 'today', label: 'Follow-up today' }, { value: 'overdue', key: 'overdue', label: 'Overdue' },
  { value: 'visited', key: 'visited', label: 'Site visit done' }, { value: 'notvisited', key: 'notvisited', label: 'Not visited' }, { value: 'unassigned', key: 'unassigned', label: 'Unassigned' },
];

export default function Leads() {
  const { user, can } = useAuth();
  const { meta } = useMeta();
  const toast = useToast();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const get = (k: string) => sp.get(k) || '';
  const list = (k: string) => (sp.get(k) ? sp.get(k)!.split(',') : []);
  const setParam = (patch: Record<string, string | string[] | null>, keepPage = false) => {
    const n = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) { const s = Array.isArray(v) ? v.join(',') : v; if (s) n.set(k, s); else n.delete(k); }
    if (!keepPage) n.delete('page');
    setSp(n, { replace: true });
  };
  const [q, setQ] = useState(get('q'));
  const dq = useDebounced(q, 300);
  useEffect(() => { if (dq !== get('q')) setParam({ q: dq }); }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps

  const query = {
    tab: get('tab'), q: get('q'), status: get('status'), source: get('source'), priority: get('priority'), assignee: get('assignee'), project: get('project'),
    created: get('created'), from: get('from'), to: get('to'), sort: get('sort') || 'updated', dir: get('dir') || 'desc', page: get('page') || 1, pageSize: get('pageSize') || 25,
  };
  const { data, error, loading, reload } = useFetch<ListRes>('/leads', query);
  const [selected, setSelected] = useState<number[]>([]);
  useEffect(() => setSelected([]), [sp]);

  const [addOpen, setAddOpen] = useState(sp.get('add') === '1');
  useEffect(() => { if (sp.get('add') === '1') setAddOpen(true); }, [sp]);
  const [editLead, setEditLead] = useState<Lead | null>(null);
  const [statusLead, setStatusLead] = useState<Lead | null>(null);
  const [shareId, setShareId] = useState<number | null>(null);
  const [followId, setFollowId] = useState<number | null>(null);
  const [logId, setLogId] = useState<number | null>(null);
  const [assign, setAssign] = useState<{ ids: number[]; current?: number | null } | null>(null);
  const [bulkStatus, setBulkStatus] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [del, setDel] = useState<number[] | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  const isExec = user?.base === 'executive';
  const hideAssignee = !!data?.hideAssignee;
  const showAssignee = !hideAssignee && !isExec;
  const items = data?.items || [];
  const allSel = items.length > 0 && items.every((l) => selected.includes(l.id));
  const sub = user?.subscription;
  const usagePct = sub && sub.limits.leads ? Math.round((sub.usage.leads / sub.limits.leads) * 100) : 0;
  const assignees = useMemo(() => (meta?.employees || []).filter((e) => meta?.assignable.includes(e.id)), [meta]);
  const filtersOn = ['status', 'source', 'priority', 'assignee', 'project', 'created'].some((k) => sp.get(k));

  function sortBy(col: string) {
    const cur = get('sort') || 'updated';
    setParam({ sort: col, dir: cur === col && get('dir') !== 'asc' ? 'asc' : col === cur ? 'desc' : col === 'followup' || col === 'name' ? 'asc' : 'desc' }, true);
  }
  const sortIcon = (col: string) => (get('sort') === col ? <Icon name={get('dir') === 'asc' ? 'chevronDown' : 'chevronRight'} size={12} style={{ transform: get('dir') === 'asc' ? 'rotate(180deg)' : 'rotate(-90deg)' }} /> : null);

  async function doExport() {
    setExporting(true);
    try { await download('/leads/export', { ...query, page: undefined, pageSize: undefined }, 'leads.csv'); toast.success('Export downloaded'); }
    catch (e: any) { toast.error(e.message); } finally { setExporting(false); }
  }
  async function doDelete(ids: number[]) {
    const r = await post('/leads/bulk', { ids, action: 'delete' });
    toast.success(`${r.done} lead${r.done === 1 ? '' : 's'} moved to the recycle bin`); reload();
  }
  const closeAdd = () => { setAddOpen(false); if (sp.get('add')) { const n = new URLSearchParams(sp); n.delete('add'); setSp(n, { replace: true }); } };

  const rowActions = (l: Lead) => (
    <Menu trigger={(open) => <IconButton icon="more" label="More actions" onClick={open} />}>
      {(close) => (<>
        {can('leads', 'edit') && <button type="button" onClick={() => { close(); setStatusLead(l); }}><Icon name="statusUpdate" size={16} />Update status</button>}
        {can('leads', 'edit') && <button type="button" onClick={() => { close(); setFollowId(l.id); }}><Icon name="clock" size={16} />Schedule follow-up</button>}
        {can('leads', 'edit') && <button type="button" onClick={() => { close(); setLogId(l.id); }}><Icon name="phone" size={16} />Log call / visit / note</button>}
        {l.email && <a href={`mailto:${l.email}`} onClick={close}><Icon name="mail" size={16} />Email</a>}
        {can('leads', 'edit') && <button type="button" onClick={() => { close(); setEditLead(l); }}><Icon name="edit" size={16} />Edit</button>}
        {can('leads', 'assign') && <button type="button" onClick={() => { close(); setAssign({ ids: [l.id], current: l.assignee_id }); }}><Icon name="assign" size={16} />{l.assignee_id ? 'Reassign' : 'Assign'}</button>}
        {can('leads', 'delete') && <button type="button" style={{ color: '#B91C1C' }} onClick={() => { close(); setDel([l.id]); }}><Icon name="trash" size={16} />Delete</button>}
      </>)}
    </Menu>
  );
  const fu = (l: Lead) => {
    if (!l.next_followup) return <span className="muted">—</span>;
    const t = followUp(l.next_followup);
    return <span className={isOverdue(l.next_followup) ? 'fu-overdue' : t.startsWith('Today') ? 'fu-today' : ''}>{t}</span>;
  };

  return (
    <Page>
      <PageHeader title={isExec ? 'My leads' : 'Leads'} crumbs={[{ label: user?.company?.name || 'Company' }, { label: 'Leads' }]}
        lede={isExec ? 'Leads assigned to you — call, follow up and update status' : 'All leads in your data scope; mobile number is the only required field'}
        actions={<>
          {can('leads', 'add') && <Button icon="import" onClick={() => setImportOpen(true)} className="hide-mobile">Import</Button>}
          {can('leads', 'export') && <Button icon="export" loading={exporting} onClick={doExport} className="hide-mobile">Export</Button>}
          {can('leads', 'add') && <Button variant="primary" icon="plus" onClick={() => setAddOpen(true)}>Add lead</Button>}
        </>} />

      {usagePct >= 90 && <Banner tone={usagePct >= 100 ? 'danger' : 'warn'} action={can('subscription') ? <Button size="sm" to="/subscription">Upgrade</Button> : undefined}>
        {usagePct >= 100 ? 'Lead limit reached — new leads cannot be added until you upgrade.' : `You have used ${usagePct}% of your ${sub?.plan?.name} plan's ${num(sub?.limits.leads)} leads.`}
      </Banner>}

      <div className="quick-tabs" role="tablist" aria-label="Quick filters">
        {TABS.filter((t) => !(isExec && t.key === 'unassigned')).map((t) => (
          <Chip key={t.key} active={get('tab') === t.value} onClick={() => setParam({ tab: t.value })} count={data?.counts?.[t.key] ?? undefined}>{t.label}</Chip>
        ))}
      </div>

      <div className="filters-row">
        <SearchInput value={q} onChange={setQ} placeholder="Search name, mobile, email" style={{ width: 280, maxWidth: '100%' }} />
        <FilterMenu label="Status" value={list('status')} onChange={(v) => setParam({ status: v })} options={(meta?.settings.leadStatuses || []).map((s) => ({ value: s.name, label: s.name }))} />
        <select className="select compact" aria-label="Project" value={get('project')} onChange={(e) => setParam({ project: e.target.value })}>
          <option value="">All projects</option>{(meta?.projects || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <FilterMenu label="Source" value={list('source')} onChange={(v) => setParam({ source: v })} options={(meta?.settings.sources || []).map((s) => ({ value: s, label: s }))} />
        {showAssignee && <FilterMenu label="Assignee" value={list('assignee')} onChange={(v) => setParam({ assignee: v })} options={[{ value: 'none', label: 'Unassigned' }, ...assignees.map((e) => ({ value: String(e.id), label: e.name }))]} />}
        <FilterMenu label="Priority" value={list('priority')} onChange={(v) => setParam({ priority: v })} options={PRIORITIES.map((p) => ({ value: p, label: p }))} />
        <select className="select compact" aria-label="Created" value={get('created')} onChange={(e) => setParam({ created: e.target.value, ...(e.target.value !== 'custom' ? { from: null, to: null } : {}) })}>
          {CREATED_PRESETS.map((p) => <option key={p.value} value={p.value}>{p.value ? `Created: ${p.label}` : 'Created: Any time'}</option>)}
        </select>
        {get('created') === 'custom' && <>
          <input className="input" type="date" aria-label="From" style={{ height: 34, width: 150 }} value={get('from')} onChange={(e) => setParam({ from: e.target.value })} />
          <input className="input" type="date" aria-label="To" style={{ height: 34, width: 150 }} value={get('to')} onChange={(e) => setParam({ to: e.target.value })} />
        </>}
        {filtersOn && <Button variant="ghost" size="sm" onClick={() => setParam({ status: null, source: null, priority: null, assignee: null, project: null, created: null, from: null, to: null })}>Clear filters</Button>}
      </div>

      {selected.length > 0 && (
        <div className="bulkbar" role="region" aria-label="Bulk actions">
          <span>{selected.length} selected</span>
          {can('leads', 'assign') && <Button size="sm" icon="assign" onClick={() => setAssign({ ids: selected })}>Assign</Button>}
          {can('leads', 'edit') && <Button size="sm" icon="statusUpdate" onClick={() => setBulkStatus(true)}>Change status</Button>}
          {can('leads', 'edit') && <Button size="sm" icon="building" onClick={() => setMapOpen(true)}>Map project</Button>}
          {can('leads', 'delete') && <Button size="sm" variant="danger-outline" icon="trash" onClick={() => setDel(selected)}>Delete</Button>}
          <Button size="sm" variant="ghost" onClick={() => setSelected([])}>Clear</Button>
        </div>
      )}

      {error ? <ErrorState message={error} onRetry={reload} /> : !data && loading ? <Loading /> : (
        <>
          <div className="table-wrap lead-table" style={{ opacity: loading ? 0.6 : 1 }}>
            <table className="tbl">
              <thead><tr>
                <th style={{ width: 36 }}><input type="checkbox" aria-label="Select all" checked={allSel} onChange={(e) => setSelected(e.target.checked ? items.map((l) => l.id) : [])} /></th>
                <th className="sortable" onClick={() => sortBy('name')}>Lead {sortIcon('name')}</th>
                <th>Interested project</th><th>Unit type</th>
                <th className="sortable" onClick={() => sortBy('budget')}>Budget {sortIcon('budget')}</th>
                <th>Source</th>
                <th className="sortable" onClick={() => sortBy('status')}>Status {sortIcon('status')}</th>
                <th>Priority</th>{showAssignee && <th>Assignee</th>}
                <th className="sortable" onClick={() => sortBy('followup')}>Next follow-up {sortIcon('followup')}</th>
                <th>Actions</th>
              </tr></thead>
              <tbody>
                {items.map((l) => (
                  <tr key={l.id} className={selected.includes(l.id) ? 'selected' : ''}>
                    <td><input type="checkbox" aria-label={`Select ${l.name || l.mobile}`} checked={selected.includes(l.id)} onChange={(e) => setSelected((s) => (e.target.checked ? [...s, l.id] : s.filter((x) => x !== l.id)))} /></td>
                    <td><Person name={l.name || 'Unnamed lead'} sub={l.mobile} to={`/leads/${l.id}`} /></td>
                    <td style={{ maxWidth: 200 }}>{l.projects.length ? l.projects.join(', ') : <span className="muted">—</span>}</td>
                    <td className="nowrap">{l.unit_type || '—'}</td>
                    <td className="nowrap num">{budget(l.budget_min, l.budget_max)}</td>
                    <td className="nowrap">{l.source || '—'}</td>
                    <td><Pill color={statusColor(l.status, meta?.settings)}>{l.status}</Pill></td>
                    <td><Pill color={statusColor(l.priority)}>{l.priority}</Pill></td>
                    {showAssignee && <td className="nowrap">{l.assignee_name || <span className="muted">Unassigned</span>}</td>}
                    <td className="nowrap">{fu(l)}</td>
                    <td className="actions">
                      <a className="icon-btn" href={telHref(l.mobile)} aria-label={`Call ${l.name || l.mobile}`} title="Call"><Icon name="phone" size={16} /></a>
                      <a className="icon-btn" href={waHref(l.whatsapp || l.mobile)} target="_blank" rel="noreferrer" aria-label="WhatsApp" title="WhatsApp" style={{ color: 'var(--wa)' }}><Icon name="whatsapp" size={16} /></a>
                      {can('leads', 'share') && <IconButton icon="share" label="Share project details" onClick={() => setShareId(l.id)} />}
                      {rowActions(l)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!items.length && <Empty icon="target" title="No leads match" action={can('leads', 'add') ? <Button variant="primary" icon="plus" onClick={() => setAddOpen(true)}>Add lead</Button> : undefined}>Try another tab, clear filters, or add a new lead.</Empty>}
            {data && data.total > 0 && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => setParam({ page: String(p) }, true)} onPageSize={(n) => setParam({ pageSize: String(n) })} />}
          </div>

          <div className="lead-cards">
            {items.map((l) => (
              <article key={l.id} className="lead-card">
                <div className="lc-top">
                  <Avatar name={l.name || l.mobile} size={38} />
                  <Link to={`/leads/${l.id}`} className="grow" style={{ color: 'inherit' }}>
                    <div className="strong">{l.name || 'Unnamed lead'}</div>
                    <div className="small muted">{l.mobile}</div>
                  </Link>
                  <Pill color={statusColor(l.status, meta?.settings)}>{l.status}</Pill>
                </div>
                <div className="lc-meta">
                  {l.projects[0] && <span><Icon name="building" size={13} /> {l.projects.join(', ')}</span>}
                  {l.next_followup && <span>· <Icon name="clock" size={13} /> {fu(l)}</span>}
                  <Pill color={statusColor(l.priority)}>{l.priority}</Pill>
                  {showAssignee && l.assignee_name && <span>· {l.assignee_name}</span>}
                </div>
                <div className="lc-actions">
                  <a className="btn btn-secondary btn-sm" href={telHref(l.mobile)}><Icon name="phone" size={15} />Call</a>
                  <a className="btn btn-whatsapp btn-sm" href={waHref(l.whatsapp || l.mobile)} target="_blank" rel="noreferrer"><Icon name="whatsapp" size={15} />WhatsApp</a>
                  {can('leads', 'share') && <IconButton icon="share" label="Share" onClick={() => setShareId(l.id)} />}
                  {rowActions(l)}
                </div>
              </article>
            ))}
            {!items.length && <Empty icon="target" title="No leads match">Try another tab or clear filters.</Empty>}
            {data && data.total > data.pageSize && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => setParam({ page: String(p) }, true)} />}
          </div>
        </>
      )}

      <LeadFormModal open={addOpen || !!editLead} lead={editLead} onClose={() => { closeAdd(); setEditLead(null); }} onSaved={(id) => { if (!editLead) setTimeout(() => nav(`/leads/${id}`), 0); else reload(); }} />
      {statusLead && <StatusModal open onClose={() => setStatusLead(null)} lead={statusLead} onDone={({ clientId }) => { reload(); if (clientId) toast.info('Open the client from Clients to add the payment schedule'); }} />}
      <StatusModal open={bulkStatus} onClose={() => setBulkStatus(false)} bulkIds={selected} onDone={() => reload()} />
      {shareId && <ShareModal open onClose={() => setShareId(null)} leadId={shareId} />}
      {followId && <FollowupModal open onClose={() => setFollowId(null)} leadId={followId} onDone={reload} />}
      {logId && <LogActivityModal open onClose={() => setLogId(null)} leadId={logId} onDone={reload} />}
      <AssignModal open={!!assign} onClose={() => setAssign(null)} ids={assign?.ids || []} current={assign?.current} onDone={reload} />
      <MapProjectModal open={mapOpen} onClose={() => setMapOpen(false)} ids={selected} onDone={reload} />
      <ImportModal open={importOpen} onClose={() => setImportOpen(false)} onDone={reload} />
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} danger confirmLabel="Delete" title={del && del.length > 1 ? `Delete ${del.length} leads?` : 'Delete this lead?'}
        message="Deleted leads go to the Recycle Bin for 30 days and can be restored by Admin." onConfirm={() => doDelete(del || [])} />
    </Page>
  );
}
