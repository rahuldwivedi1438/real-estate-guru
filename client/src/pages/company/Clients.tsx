// Clients list (PRD §6.5): quick tabs, search & filters, export, scope-limited rows.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Page } from '../../layouts/Shell';
import { Icon } from '../../components/Icon';
import { Button, Chip, ErrorState, Empty, IconButton, Loading, PageHeader, Pagination, Person, Pill, SearchInput, SelectInput, useToast } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { useDebounced, useFetch } from '../../lib/hooks';
import { useMeta, statusColor } from '../../lib/meta';
import { download } from '../../lib/api';
import { date, inr, telHref, waHref } from '../../lib/format';

const TABS = [
  { key: '', label: 'All', count: 'all' }, { key: 'payment_due', label: 'Payment due' }, { key: 'fully_paid', label: 'Fully paid' },
  { key: 'agreement_signed', label: 'Agreement signed' }, { key: 'registry_done', label: 'Registry done / sold' }, { key: 'cancelled', label: 'Cancelled (token refunded)' },
];

export type ClientRow = {
  id: number; name: string; mobile: string; email: string | null; project_name: string | null; unit_label: string | null; deal_value: number; token_amount: number; token_date: string | null;
  status: string; payment_state: string; agreement_status: string; assignee_name: string | null; second_assignee_name: string | null; financier_name: string | null;
  net_payable?: number; received?: number; pending?: number; overdue?: number; next_due?: { date: string; amount: number; label: string } | null;
};

export default function Clients() {
  const { can } = useAuth();
  const { meta } = useMeta();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') || '';
  const [q, setQ] = useState(sp.get('q') || '');
  const dq = useDebounced(q);
  const [project, setProject] = useState(''); const [assignee, setAssignee] = useState(''); const [financier, setFinancier] = useState('');
  const [page, setPage] = useState(1); const [pageSize, setPageSize] = useState(25);
  useEffect(() => setPage(1), [tab, dq, project, assignee, financier, pageSize]);
  const query = { tab, q: dq, project, assignee, financier, page, pageSize };
  const { data, error, loading, reload } = useFetch<{ items: ClientRow[]; total: number; counts: Record<string, number>; financiers: string[]; finance: { view: boolean } }>('/clients', query);
  const fin = data?.finance.view;
  const [busy, setBusy] = useState(false);

  async function exportCsv() {
    setBusy(true);
    try { await download('/clients/export', { tab, q: dq, project, assignee, financier }, 'clients.csv'); toast.success('Export downloaded'); }
    catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  }
  const scoped = meta?.employees.filter((e) => meta.assignable.includes(e.id)) || [];

  return (
    <Page>
      <PageHeader title="Clients" lede="Leads become clients automatically when the token is received"
        actions={can('clients', 'export') && <Button icon="download" onClick={exportCsv} loading={busy}>Export</Button>} />
      <div className="row wrap" role="tablist" aria-label="Client status">
        {TABS.map((t) => (
          <Chip key={t.key} active={tab === t.key} count={data?.counts[t.count || t.key] ?? 0}
            onClick={() => { const n = new URLSearchParams(sp); if (t.key) n.set('tab', t.key); else n.delete('tab'); setSp(n, { replace: true }); }}>{t.label}</Chip>
        ))}
      </div>
      <div className="toolbar">
        <SearchInput value={q} onChange={setQ} placeholder="Search client, unit, mobile" style={{ width: 300, maxWidth: '100%' }} />
        <SelectInput aria-label="Project" value={project} onChange={(e) => setProject(e.target.value)} placeholder="All projects" options={(meta?.projects || []).map((p) => ({ value: p.id, label: p.name }))} />
        <SelectInput aria-label="Assignee" value={assignee} onChange={(e) => setAssignee(e.target.value)} placeholder="All assignees" options={scoped.map((e) => ({ value: e.id, label: e.name }))} />
        {fin && <SelectInput aria-label="Financier" value={financier} onChange={(e) => setFinancier(e.target.value)} placeholder="All financiers" options={[...(data?.financiers || []), 'Self-funded']} />}
        {(project || assignee || financier || q) && <Button variant="ghost" size="sm" onClick={() => { setProject(''); setAssignee(''); setFinancier(''); setQ(''); }}>Clear filters</Button>}
      </div>

      {error ? <ErrorState message={error} onRetry={reload} /> : !data ? <Loading /> : (
        <div className="table-wrap" style={{ opacity: loading ? 0.6 : 1 }}>
          {!data.items.length ? <Empty icon="usercheck" title="No clients here yet">Clients appear when a lead's status is set to “Token received”.</Empty> : (
            <table className="tbl">
              <thead><tr>
                <th>Client</th><th>Project · unit</th><th className="right">Deal value</th>
                {fin && <><th className="right">Received</th><th className="right">Pending</th></>}
                <th>Payment</th><th>Agreement</th><th>Assignees</th><th><span className="sr-only">Actions</span></th>
              </tr></thead>
              <tbody>
                {data.items.map((c) => (
                  <tr key={c.id}>
                    <td className="nowrap"><Person name={c.name} sub={c.mobile} to={`/clients/${c.id}`} /></td>
                    <td className="nowrap" title={`Token ${date(c.token_date)}`}><div className="cell-main" style={{ fontWeight: 500 }}>{c.project_name || '—'}</div><div className="cell-sub">{c.unit_label || '—'}</div></td>
                    <td className="right num nowrap">{inr(c.deal_value)}</td>
                    {fin && <><td className="right num nowrap">{inr(c.received)}</td><td className="right num nowrap">{inr(c.pending)}{!!c.overdue && <div className="cell-sub" style={{ color: 'var(--danger)' }}>{inr(c.overdue)} overdue</div>}</td></>}
                    <td><Pill color={statusColor(c.payment_state)}>{c.payment_state}</Pill></td>
                    <td><Pill color={c.agreement_status === 'Signed' ? 'green' : 'amber'}>{c.agreement_status}</Pill></td>
                    <td className="small nowrap">{c.assignee_name || '—'}{c.second_assignee_name && <span className="muted"> · {c.second_assignee_name}</span>}</td>
                    <td className="actions">
                      <a className="icon-btn" href={telHref(c.mobile)} aria-label={`Call ${c.name}`} title="Call"><Icon2 name="phone" /></a>
                      <a className="icon-btn" href={waHref(c.mobile)} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${c.name}`} title="WhatsApp" style={{ color: 'var(--wa)' }}><Icon2 name="whatsapp" /></a>
                      <IconButton icon="chevronRight" label={`Open ${c.name}`} to={`/clients/${c.id}`} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <Pagination page={page} pageSize={pageSize} total={data.total} onPage={setPage} onPageSize={setPageSize} />
        </div>
      )}
      {data && !fin && <div className="small muted">Payment amounts are visible only to roles granted in Settings → Finance access.</div>}
    </Page>
  );
}

const Icon2 = ({ name }: { name: 'phone' | 'whatsapp' }) => <Icon name={name} size={16} />;
