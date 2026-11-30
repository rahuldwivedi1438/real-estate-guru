// Employees list (PRD §6.3): tabs by role, search, filters, export, add/edit, deactivate, impersonate, org chart.
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Page } from '../../layouts/Shell';
import {
  Button, Chip, Empty, ErrorState, IconButton, Loading, Modal, PageHeader, Pagination, Person, Pill, SearchInput, SelectInput, useToast,
} from '../../components/ui';
import { download, post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useDebounced, useFetch } from '../../lib/hooks';
import { useMeta, statusColor } from '../../lib/meta';
import { date, num, time } from '../../lib/format';
import { DeactivateModal, EmployeeModal } from './people/EmployeeForms';

type Emp = { id: number; emp_code: string; name: string; mobile: string; photo: string | null; joining_date: string; status: string; manager_id: number | null; role: string; base: string; manager_name: string | null; today_type: string | null; today_in: string | null; today_late: number };
const TABS = [['all', 'All'], ['managers', 'Managers'], ['tls', 'Team Leaders'], ['executives', 'Executives'], ['backoffice', 'Back office'], ['deactivated', 'Deactivated']] as const;

export function todayLabel(e: { today_type: string | null; today_late: number; base: string }) {
  if (['admin', 'director'].includes(e.base) && !e.today_type) return { label: 'Exempt', color: 'gray' };
  if (!e.today_type) return { label: 'Not marked', color: 'gray' };
  if (e.today_late && e.today_type === 'Present') return { label: 'Late', color: 'amber' };
  return { label: e.today_type, color: statusColor(e.today_type) };
}

export function useImpersonate() {
  const { setSession } = useAuth(); const nav = useNavigate(); const toast = useToast();
  return async (id: number, name: string) => {
    try { const r = await post(`/auth/impersonate/${id}`); setSession(r.token, r.user); toast.info(`Viewing as ${name}`); nav('/dashboard'); }
    catch (e: any) { toast.error(e.message); }
  };
}

export default function Employees() {
  const { user, can } = useAuth(); const { meta } = useMeta(); const nav = useNavigate(); const toast = useToast();
  const impersonate = useImpersonate();
  const [tab, setTab] = useState('all'); const [q, setQ] = useState(''); const dq = useDebounced(q);
  const [roleId, setRoleId] = useState(''); const [mgr, setMgr] = useState(''); const [today, setToday] = useState(''); const [joined, setJoined] = useState('');
  const [page, setPage] = useState(1); const [pageSize, setPageSize] = useState(25);
  const [adding, setAdding] = useState(false); const [editing, setEditing] = useState<any>(null); const [deact, setDeact] = useState<any>(null); const [org, setOrg] = useState(false);
  const query = { tab, q: dq, role_id: roleId, manager_id: mgr, today, joined_from: joined, page, pageSize };
  const { data, loading, error, reload } = useFetch<{ items: Emp[]; total: number; counts: Record<string, number> }>('/employees', query);
  const sub = user?.subscription;
  const canImp = user?.base === 'admin' || (user?.base === 'director' && meta?.settings.security?.directorImpersonation);
  const managers = (meta?.employees || []).filter((e) => ['admin', 'director', 'manager', 'tl'].includes(e.base) && e.status === 'Active');
  const reset = () => setPage(1);

  async function activate(e: Emp) {
    try { await post(`/employees/${e.id}/activate`); toast.success(`${e.name} reactivated`); reload(); } catch (err: any) { toast.error(err.message); }
  }

  return (
    <Page>
      <PageHeader title="Employees" crumbs={[{ label: user?.company?.name || 'Company' }, { label: 'Employees' }]}
        lede={sub?.plan ? `${num(sub.usage.employees)} of ${num(sub.limits.employees)} employees used on the ${sub.plan.name} plan` : 'Your team, roles and reporting lines'}
        actions={<>
          <Button icon="orgchart" onClick={() => setOrg(true)}>Org chart</Button>
          {can('employees', 'export') && <Button icon="export" onClick={() => download('/employees/export', query, 'employees.csv').catch((e) => toast.error(e.message))}>Export</Button>}
          {can('employees', 'add') && <Button variant="primary" icon="plus" onClick={() => setAdding(true)} disabled={user?.readOnly}>Add employee</Button>}
        </>} />

      <div className="row wrap" style={{ gap: 8 }}>
        {TABS.map(([k, l]) => <Chip key={k} active={tab === k} count={data?.counts?.[k]} onClick={() => { setTab(k); reset(); }}>{l}</Chip>)}
      </div>
      <div className="row wrap" style={{ gap: 8 }}>
        <SearchInput value={q} onChange={(v) => { setQ(v); reset(); }} placeholder="Search name, ID, mobile" style={{ width: 280 }} />
        <SelectInput aria-label="Role" value={roleId} onChange={(e) => { setRoleId(e.target.value); reset(); }} placeholder="All roles" options={(meta?.roles || []).map((r) => ({ value: r.id, label: r.name }))} />
        <SelectInput aria-label="Reporting manager" value={mgr} onChange={(e) => { setMgr(e.target.value); reset(); }} placeholder="Any manager" options={managers.map((m) => ({ value: m.id, label: m.name }))} />
        <SelectInput aria-label="Today" value={today} onChange={(e) => { setToday(e.target.value); reset(); }} placeholder="Today: Any" options={['Present', 'Late', 'Absent', 'On leave', 'Half day', 'Not marked'].map((x) => ({ value: x, label: `Today: ${x}` }))} />
        <label className="row gap4 small slate">Joined after<input className="input" type="date" style={{ width: 150 }} value={joined} onChange={(e) => { setJoined(e.target.value); reset(); }} /></label>
      </div>

      <div className="table-wrap">
        {loading && !data ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : !data?.items.length ? (
          <Empty icon="users" title={q || roleId || mgr || today ? 'No employees match these filters' : 'No employees here yet'}>
            {can('employees', 'add') && tab === 'all' && <Button variant="primary" icon="plus" onClick={() => setAdding(true)}>Add employee</Button>}
          </Empty>
        ) : (
          <>
            <table className="tbl">
              <thead><tr><th>Employee</th><th>Role</th><th>Reports to</th><th className="hide-mobile">Mobile</th><th className="hide-mobile">Joined</th><th>Today</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {data.items.map((e) => {
                  const t = todayLabel(e);
                  return (
                    <tr key={e.id}>
                      <td><Person name={e.name} sub={e.emp_code} src={e.photo} to={`/employees/${e.id}`} /></td>
                      <td>{e.role}</td>
                      <td>{e.manager_name || <span className="muted">—</span>}</td>
                      <td className="hide-mobile nowrap">{e.mobile}</td>
                      <td className="hide-mobile nowrap">{date(e.joining_date)}</td>
                      <td><Pill color={t.color} title={e.today_in ? `In ${time(e.today_in)}` : undefined}>{t.label}</Pill></td>
                      <td><Pill color={statusColor(e.status)}>{e.status}</Pill></td>
                      <td className="actions">
                        <IconButton icon="eye" label="View" onClick={() => nav(`/employees/${e.id}`)} />
                        {can('employees', 'edit') && e.status === 'Active' && <IconButton icon="edit" label="Edit" onClick={() => setEditing(e)} disabled={user?.readOnly} />}
                        {canImp && e.status === 'Active' && e.id !== user?.id && e.base !== 'admin' && !user?.impersonator && <IconButton icon="swap" label={`Log in as ${e.name}`} onClick={() => impersonate(e.id, e.name)} />}
                        {can('employees', 'edit') && e.id !== user?.id && (e.status === 'Active'
                          ? <IconButton icon="lock" label="Deactivate" onClick={() => setDeact(e)} disabled={user?.readOnly} />
                          : <IconButton icon="refresh" label="Reactivate" onClick={() => activate(e)} disabled={user?.readOnly} />)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <Pagination page={page} pageSize={pageSize} total={data.total} onPage={setPage} onPageSize={(n) => { setPageSize(n); reset(); }} />
          </>
        )}
      </div>

      <EmployeeModal open={adding} onClose={() => setAdding(false)} onSaved={(id) => nav(`/employees/${id}`)} />
      <EmployeeModal open={!!editing} onClose={() => setEditing(null)} employee={editingFull(editing)} onSaved={() => reload()} />
      <DeactivateModal open={!!deact} onClose={() => setDeact(null)} employee={deact} onDone={reload} />
      <OrgChart open={org} onClose={() => setOrg(false)} />
    </Page>
  );
}

/** The list row lacks some fields; edit modal loads the full record. */
function editingFull(e: any) { return e ? { ...e, __partial: true } : undefined; }

function OrgChart({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data } = useFetch<any[]>(open ? '/employees/org' : null);
  const tree = useMemo(() => {
    const list = data || []; const ids = new Set(list.map((e) => e.id));
    const kids = new Map<number | null, any[]>();
    for (const e of list) { const k = e.manager_id && ids.has(e.manager_id) ? e.manager_id : null; if (!kids.has(k)) kids.set(k, []); kids.get(k)!.push(e); }
    return kids;
  }, [data]);
  const Node = ({ e, depth }: { e: any; depth: number }) => (
    <div style={{ marginLeft: depth ? 22 : 0, borderLeft: depth ? '2px solid var(--border)' : 'none', paddingLeft: depth ? 12 : 0 }}>
      <Link to={`/employees/${e.id}`} onClick={onClose} className="row" style={{ padding: '6px 0', color: 'var(--ink)' }}>
        <Person name={e.name} sub={e.role_name} src={e.photo} size={28} />
        <span className="small muted">{(tree.get(e.id) || []).length ? `${(tree.get(e.id) || []).length} reports` : ''}</span>
      </Link>
      {(tree.get(e.id) || []).map((c) => <Node key={c.id} e={c} depth={depth + 1} />)}
    </div>
  );
  return (
    <Modal open={open} onClose={onClose} title="Org chart" sub="Reporting lines drive data visibility and approvals" size="md">
      {!data ? <Loading /> : (tree.get(null) || []).map((e) => <Node key={e.id} e={e} depth={0} />)}
    </Modal>
  );
}
