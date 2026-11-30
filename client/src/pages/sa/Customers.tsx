// Customers (tenants) list — PRD §5.3. Tabs by lifecycle, search, plan/city filters, export, add.
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Page } from '../../layouts/Shell';
import { Button, Chip, ConfirmDialog, Empty, ErrorState, IconButton, Loading, Menu, PageHeader, Pagination, Person, Pill, SearchInput, useToast } from '../../components/ui';
import { Icon } from '../../components/Icon';
import { useDebounced, useFetch } from '../../lib/hooks';
import { del, download, get, post } from '../../lib/api';
import { num } from '../../lib/format';
import { CustomerFormModal, useSaCan } from './components';
import { expiryLabel } from './Dashboard';

const TABS = [['all', 'All'], ['active', 'Active'], ['expiring', 'Expiring soon'], ['grace', 'Grace period'], ['expired', 'Expired'], ['deactivated', 'Deactivated']] as const;

export default function SaCustomers() {
  const can = useSaCan(); const nav = useNavigate(); const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const [tab, setTab] = useState(sp.get('tab') || 'all');
  const [q, setQ] = useState(''); const dq = useDebounced(q);
  const [plan, setPlan] = useState(''); const [city, setCity] = useState('');
  const [page, setPage] = useState(1); const [pageSize, setPageSize] = useState(25);
  const [add, setAdd] = useState(false);
  const [edit, setEdit] = useState<any>(null);
  const [confirm, setConfirm] = useState<{ kind: 'deactivate' | 'delete'; c: any } | null>(null);
  const [plans, setPlans] = useState<any[]>([]);
  useEffect(() => { get('/meta/platform').then((m) => setPlans(m.plans)).catch(() => {}); }, []);
  useEffect(() => { setPage(1); }, [tab, dq, plan, city, pageSize]);
  useEffect(() => { if (sp.get('add')) { setAdd(true); sp.delete('add'); setSp(sp, { replace: true }); } }, [sp, setSp]);
  const query = { tab, q: dq, plan, city, page, pageSize };
  const { data, error, loading, reload } = useFetch<any>('/sa/customers', query);

  async function setStatus(c: any, status: string, reason = '') {
    try { await post(`/sa/customers/${c.id}/status`, { status, reason }); toast.success(status === 'Active' ? `${c.name} reactivated` : `${c.name} deactivated`); reload(); }
    catch (e: any) { toast.error(e.message); throw e; }
  }
  async function remove(c: any, reason: string) { await del(`/sa/customers/${c.id}`, { reason }); toast.success(`${c.name} deleted`); reload(); }
  async function openEdit(id: number) { try { setEdit((await get(`/sa/customers/${id}`)).customer); } catch (e: any) { toast.error(e.message); } }

  return (
    <Page>
      <PageHeader title="Customers" lede="Real estate companies and broker partners subscribed to Real eState Guru"
        actions={<>
          {can('customers', 'export') && <Button icon="export" onClick={() => download('/sa/customers/export', { tab, q: dq, plan, city }, 'customers.csv')}>Export</Button>}
          {can('customers', 'add') && <Button variant="primary" icon="plus" onClick={() => setAdd(true)}>Add customer</Button>}
        </>} />

      <div className="row wrap">
        {TABS.map(([k, l]) => <Chip key={k} active={tab === k} onClick={() => setTab(k)} count={data?.counts?.[k]}>{l}</Chip>)}
      </div>
      <div className="sa-filters">
        <SearchInput value={q} onChange={setQ} placeholder="Search company, owner, mobile" style={{ width: 320, maxWidth: '100%' }} />
        <select className="select" aria-label="Plan" value={plan} onChange={(e) => setPlan(e.target.value)}>
          <option value="">Plan: All</option>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select className="select" aria-label="City" value={city} onChange={(e) => setCity(e.target.value)}>
          <option value="">City: All</option>{(data?.cities || []).map((c: string) => <option key={c}>{c}</option>)}
        </select>
        {(q || plan || city) && <Button variant="ghost" size="sm" onClick={() => { setQ(''); setPlan(''); setCity(''); }}>Clear filters</Button>}
      </div>

      {error ? <ErrorState message={error} onRetry={reload} /> : !data ? <Loading /> : (
        <div className="table-wrap" style={{ opacity: loading ? 0.6 : 1 }}>
          {!data.items.length ? <Empty icon="building" title="No customers match" action={can('customers', 'add') ? <Button variant="primary" icon="plus" onClick={() => setAdd(true)}>Add customer</Button> : undefined}>Try another tab or clear the filters.</Empty> : <>
            <table className="tbl">
              <thead><tr><th>Company</th><th>Plan</th><th>Valid till</th><th>Leads used</th><th className="hide-mobile">Employees</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>{data.items.map((c: any) => {
                const pct = Math.max(c.lead_limit ? Math.round((c.leads_used / c.lead_limit) * 100) : 0, c.employee_limit ? Math.round((c.employees_used / c.employee_limit) * 100) : 0);
                return (
                  <tr key={c.id}>
                    <td><Person name={c.name} sub={`${c.owner_name || ''} · ${c.city || ''}`} to={`/sa/customers/${c.id}`} /></td>
                    <td>{c.plan_name ? <Pill color="violet" dot={false}>{c.plan_name}</Pill> : '—'}</td>
                    <td className="nowrap">{expiryLabel(c.plan_expiry)}</td>
                    <td className="num nowrap">{num(c.leads_used)} / {num(c.lead_limit)}</td>
                    <td className="num hide-mobile">{num(c.employees_used)} / {num(c.employee_limit)}</td>
                    <td><StatusPill bucket={c.bucket} pct={pct} status={c.status} /></td>
                    <td className="actions">
                      <IconButton icon="eye" label="View" onClick={() => nav(`/sa/customers/${c.id}`)} />
                      {can('customers', 'edit') && <IconButton icon="edit" label="Edit" onClick={() => openEdit(c.id)} />}
                      {(can('customers', 'edit') || can('customers', 'delete')) && (
                        <Menu trigger={(o) => <IconButton icon="more" label="More actions" onClick={o} />}>
                          {(close) => <>
                            {can('customers', 'edit') && (c.status === 'Active'
                              ? <button type="button" onClick={() => { close(); setConfirm({ kind: 'deactivate', c }); }}><Icon name="lock" size={16} />Deactivate</button>
                              : <button type="button" onClick={() => { close(); setStatus(c, 'Active').catch(() => {}); }}><Icon name="refresh" size={16} />Reactivate</button>)}
                            {can('customers', 'edit') && <button type="button" onClick={() => { close(); post(`/sa/customers/${c.id}/remind`).then(() => toast.success('Reminder sent')).catch((e) => toast.error(e.message)); }}><Icon name="remind" size={16} />Send renewal reminder</button>}
                            {can('customers', 'delete') && <button type="button" style={{ color: '#B91C1C' }} onClick={() => { close(); setConfirm({ kind: 'delete', c }); }}><Icon name="trash" size={16} />Delete</button>}
                          </>}
                        </Menu>
                      )}
                    </td>
                  </tr>
                );
              })}</tbody>
            </table>
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} onPageSize={setPageSize} />
          </>}
        </div>
      )}

      <CustomerFormModal open={add} onClose={() => setAdd(false)} onSaved={(id) => nav(`/sa/customers/${id}`)} />
      <CustomerFormModal open={!!edit} initial={edit} onClose={() => setEdit(null)} onSaved={() => reload()} />
      <ConfirmDialog open={confirm?.kind === 'deactivate'} onClose={() => setConfirm(null)} title={`Deactivate ${confirm?.c.name}?`} danger confirmLabel="Deactivate"
        message="Every user of this company is logged out and cannot log in until you reactivate it. Data is kept." reasonLabel="Reason" reasonRequired
        onConfirm={(r) => setStatus(confirm!.c, 'Inactive', r)} />
      <ConfirmDialog open={confirm?.kind === 'delete'} onClose={() => setConfirm(null)} title={`Delete ${confirm?.c.name}?`} danger confirmLabel="Delete customer"
        message="The customer is soft-deleted: hidden everywhere and logins stop. Data is retained per the retention policy." reasonLabel="Reason" reasonRequired
        onConfirm={(r) => remove(confirm!.c, r)} />
    </Page>
  );
}

export function StatusPill({ bucket, pct, status }: { bucket: string; pct?: number; status: string }) {
  if (status === 'Suspended') return <Pill color="red">Suspended</Pill>;
  if (bucket === 'deactivated') return <Pill color="gray">Deactivated</Pill>;
  if (bucket === 'grace') return <Pill color="amber">Grace period</Pill>;
  if (bucket === 'expired') return <Pill color="red">Expired</Pill>;
  if (pct !== undefined && pct >= 90) return <Pill color={pct >= 100 ? 'red' : 'orange'}>Limit {pct}%</Pill>;
  if (bucket === 'expiring') return <Pill color="orange">Expiring</Pill>;
  return <Pill color="green">Active</Pill>;
}
