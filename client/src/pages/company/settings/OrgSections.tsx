// Settings → Company profile, Roles & permissions, Users & hierarchy.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { get, post, put } from '../../../lib/api';
import { useFetch } from '../../../lib/hooks';
import { useMeta } from '../../../lib/meta';
import { useAuth } from '../../../lib/auth';
import {
  Avatar, Banner, Button, Card, Checkbox, ConfirmDialog, Empty, ErrorState, FileDrop, Loading, Modal, Pill, SelectInput, TextInput, Toggle, useToast,
} from '../../../components/ui';
import { Icon } from '../../../components/Icon';
import { SectionTitle, useSettings } from './common';

/* ---------------- Company profile ---------------- */
export function CompanyProfileSection() {
  const { data, setData } = useSettings();
  const { refresh } = useAuth();
  const toast = useToast();
  const c = data.company;
  const [f, setF] = useState({ name: c.name || '', address: c.address || '', city: c.city || '', website: c.website || '', logo: c.logo || '', poc_name: c.poc_name || '', poc_mobile: c.poc_mobile || '', poc_email: c.poc_email || '' });
  const [busy, setBusy] = useState(false);
  const edit = data.isAdmin;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  async function save() {
    setBusy(true);
    try { const r = await put('/settings/company', f); setData({ ...data, company: r.company }); await refresh(); toast.success('Company profile saved'); }
    catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  }
  return (
    <div className="col gap16">
      <SectionTitle title="Company profile" lede="Shown on shared project details, invoices and the login screen" actions={edit && <Button variant="primary" icon="save" loading={busy} onClick={save}>Save changes</Button>} />
      {!edit && <Banner tone="gray" icon="lock">Only the company Admin can edit the company profile.</Banner>}
      <Card title="Brand">
        <div className="row gap16 wrap" style={{ alignItems: 'flex-start' }}>
          <Avatar name={f.name} src={f.logo || null} size={72} />
          <div className="grow" style={{ minWidth: 240 }}>
            {edit ? <FileDrop label="Company logo" hint="Square PNG or JPG, up to 10 MB" accept="image/*" value={f.logo || null} onUploaded={(url) => setF({ ...f, logo: url || '' })} />
              : <div className="slate small">Logo is managed by your Admin.</div>}
          </div>
        </div>
      </Card>
      <Card title="Details">
        <div className="form-grid two">
          <TextInput label="Display name" required value={f.name} onChange={set('name')} disabled={!edit} />
          <TextInput label="Website" value={f.website} onChange={set('website')} disabled={!edit} placeholder="https://" />
          <TextInput label="Office address" value={f.address} onChange={set('address')} disabled={!edit} span={2} />
          <TextInput label="City" value={f.city} onChange={set('city')} disabled={!edit} />
        </div>
      </Card>
      <Card title="Point of contact" sub="The person the Real eState Guru team contacts about your account">
        <div className="form-grid">
          <TextInput label="POC name" value={f.poc_name} onChange={set('poc_name')} disabled={!edit} />
          <TextInput label="POC mobile" value={f.poc_mobile} onChange={set('poc_mobile')} disabled={!edit} />
          <TextInput label="POC email" type="email" value={f.poc_email} onChange={set('poc_email')} disabled={!edit} />
        </div>
      </Card>
      <Card title="Legal details" sub="Read-only · changed via Super Admin">
        <div className="form-grid">
          <TextInput label="GSTIN" value={c.gstin || 'Not registered'} disabled />
          <TextInput label="Company PAN" value={c.pan || '—'} disabled />
          <TextInput label="RERA agent no." value={c.rera || '—'} disabled />
        </div>
        <div className="mt16"><Banner tone="info">To change legal details, <Link to="/support?raise=account">raise a support ticket</Link> — the Real eState Guru team verifies documents before updating them.</Banner></div>
      </Card>
    </div>
  );
}

/* ---------------- Roles & permissions ---------------- */
type Role = { id: number; name: string; base: string; baseLabel: string; is_default: boolean; status: string; users: number; scope: string; permissions: Record<string, string[]>; defaults: Record<string, string[]>; maskMobile: boolean };
const MODULE_LABEL: Record<string, string> = {
  dashboard: 'Dashboard', projects: 'Projects', leads: 'Leads', clients: 'Clients', finance: 'Client finance', employees: 'Employees', attendance: 'Attendance',
  leave: 'Leave', expenses: 'Expenses', requests: 'Admin requests', tickets: 'Support tickets', settings: 'Settings', subscription: 'Subscription & billing',
  impersonation: 'Log in as employee', audit: 'Audit log',
};
const ACTION_LABEL: Record<string, string> = { view: 'View', add: 'Add', edit: 'Edit', delete: 'Delete', export: 'Export', assign: 'Assign', approve: 'Approve', share: 'Share' };

export function RolesSection() {
  const { data } = useSettings();
  const { reloadMeta } = useMeta();
  const toast = useToast();
  const { data: roles, loading, error, reload } = useFetch<Role[]>('/settings/roles');
  const [selId, setSelId] = useState<number | null>(null);
  const [matrix, setMatrix] = useState<Record<string, string[]>>({});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newRole, setNewRole] = useState({ name: '', from: '' });
  const [deact, setDeact] = useState<Role | null>(null);
  const edit = data.isAdmin;
  const sel = roles?.find((r) => r.id === selId) || roles?.find((r) => r.base === 'manager') || roles?.[0];
  useEffect(() => { if (sel) { setMatrix(sel.permissions); setDirty(false); } }, [sel?.id, roles]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !roles) return <Loading />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!roles || !sel) return null;
  const locked = !edit || sel.base === 'admin';
  const toggle = (m: string, a: string) => {
    if (locked) return;
    const cur = new Set(matrix[m] || []);
    if (cur.has(a)) { cur.delete(a); if (a === 'view') cur.clear(); } else { cur.add(a); cur.add('view'); }
    setMatrix({ ...matrix, [m]: data.actions.filter((x) => cur.has(x)) }); setDirty(true);
  };
  async function saveMatrix() {
    setBusy(true);
    try { await put(`/settings/roles/${sel!.id}`, { permissions: matrix }); toast.success(`Permissions for ${sel!.name} saved`); await reload(); reloadMeta(); }
    catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  }
  async function create() {
    try { const r = await post('/settings/roles', { name: newRole.name, from_role_id: Number(newRole.from) }); toast.success('Custom role created'); setAdding(false); setNewRole({ name: '', from: '' }); await reload(); setSelId(r.id); reloadMeta(); }
    catch (e: any) { toast.error(e.message); }
  }
  async function setMask(v: boolean) {
    try { await put(`/settings/roles/${sel!.id}`, { maskMobile: v }); toast.success(v ? 'Mobile numbers will be masked for this role' : 'Mobile numbers visible for this role'); reload(); }
    catch (e: any) { toast.error(e.message); }
  }
  return (
    <div className="col gap16">
      <SectionTitle title="Roles & permissions" lede="Control who sees and does what; data scope follows the reporting line" />
      {!edit && <Banner tone="gray" icon="lock">Only the company Admin can change roles and permissions.</Banner>}
      <Card title="Roles" actions={edit && <Button icon="plus" onClick={() => setAdding(true)}>Add custom role</Button>} flush>
        <div className="table-wrap" style={{ border: 'none', boxShadow: 'none', borderRadius: 0 }}>
          <table className="tbl">
            <thead><tr><th>Role</th><th>Type</th><th>Users</th><th>Data scope</th><th>Status</th><th aria-label="Actions" /></tr></thead>
            <tbody>
              {roles.map((r) => (
                <tr key={r.id} className={r.id === sel.id ? 'selected' : ''}>
                  <td><button type="button" className="btn btn-ghost btn-sm" style={{ paddingLeft: 0, fontWeight: 700, color: 'var(--ink)' }} onClick={() => setSelId(r.id)}>{r.name}</button>{!r.is_default && <div className="cell-sub">Based on {r.baseLabel}</div>}</td>
                  <td>{r.is_default ? 'Default' : 'Custom'}</td>
                  <td className="num">{r.users}</td>
                  <td>{r.scope}</td>
                  <td><Pill color={r.status === 'Active' ? 'green' : 'gray'}>{r.status}</Pill></td>
                  <td className="actions">
                    <Button size="sm" variant="ghost" onClick={() => setSelId(r.id)}>{edit && r.base !== 'admin' ? 'Edit' : 'View'}</Button>
                    {edit && !r.is_default && (r.status === 'Active'
                      ? <Button size="sm" variant="ghost" onClick={() => setDeact(r)}>Deactivate</Button>
                      : <Button size="sm" variant="ghost" onClick={async () => { try { await put(`/settings/roles/${r.id}`, { status: 'Active' }); toast.success('Role activated'); reload(); reloadMeta(); } catch (e: any) { toast.error(e.message); } }}>Activate</Button>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title={<>Permissions · {sel.name}</>} sub={`Data scope: ${sel.scope}${sel.base === 'admin' ? ' · Admin always has full access' : ''}`}
        actions={!locked && <>
          <Button size="sm" variant="ghost" onClick={async () => { try { await post(`/settings/roles/${sel.id}/reset`); toast.success('Reset to default permissions'); reload(); reloadMeta(); } catch (e: any) { toast.error(e.message); } }}>Reset to default</Button>
          <Button variant="primary" size="sm" icon="save" disabled={!dirty} loading={busy} onClick={saveMatrix}>Save permissions</Button>
        </>}>
        <div className="table-wrap" style={{ boxShadow: 'none' }}>
          <table className="tbl">
            <thead><tr><th>Module</th>{data.actions.map((a) => <th key={a} className="center">{ACTION_LABEL[a]}</th>)}</tr></thead>
            <tbody>
              {data.modules.map((m) => (
                <tr key={m}>
                  <td className="strong nowrap">{MODULE_LABEL[m] || m}</td>
                  {data.actions.map((a) => {
                    const on = sel.base === 'admin' ? true : (matrix[m] || []).includes(a);
                    return <td key={a} className="center"><input type="checkbox" checked={on} disabled={locked} aria-label={`${MODULE_LABEL[m]} · ${ACTION_LABEL[a]}`} onChange={() => toggle(m, a)} /></td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt16 col gap12">
          <div className="toggle-row">
            <div><div className="t">Mask lead and client mobile numbers</div><div className="d">Users with this role call and WhatsApp from the app without seeing the full number</div></div>
            <Toggle checked={sel.maskMobile} disabled={!edit || sel.base === 'admin'} onChange={setMask} label="Mask mobile numbers" />
          </div>
          <div className="small muted">Giving any action also gives View. Permissions apply on the server for web and mobile.</div>
        </div>
      </Card>

      <Modal open={adding} onClose={() => setAdding(false)} title="Add custom role" sub="Start from a default role, then adjust its permissions" size="sm"
        footer={<><Button onClick={() => setAdding(false)}>Cancel</Button><Button variant="primary" disabled={!newRole.name.trim() || !newRole.from} onClick={create}>Create role</Button></>}>
        <TextInput label="Role name" required placeholder="e.g. Channel Partner, Accounts" value={newRole.name} onChange={(e) => setNewRole({ ...newRole, name: e.target.value })} />
        <SelectInput label="Copy permissions and data scope from" required placeholder="Choose a role" value={newRole.from} onChange={(e) => setNewRole({ ...newRole, from: e.target.value })}
          options={roles.filter((r) => r.base !== 'admin').map((r) => ({ value: r.id, label: `${r.name} · ${r.scope}` }))} />
      </Modal>
      <ConfirmDialog open={!!deact} onClose={() => setDeact(null)} title={`Deactivate ${deact?.name}?`} danger confirmLabel="Deactivate"
        message="Nobody can be given this role while it is inactive. Employees who have it must be moved to another role first."
        onConfirm={async () => { await put(`/settings/roles/${deact!.id}`, { status: 'Inactive' }); toast.success('Role deactivated'); reload(); reloadMeta(); }} />
    </div>
  );
}

/* ---------------- Users & hierarchy ---------------- */
type Emp = { id: number; name: string; emp_code: string; manager_id: number | null; status: string; photo: string | null; role: string; base: string; open_leads: number; clients: number };
export function HierarchySection() {
  const { data } = useSettings();
  const toast = useToast();
  const { data: emps, loading, error, reload } = useFetch<Emp[]>('/settings/hierarchy');
  const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const [opts, setOpts] = useState({ leads: true, clients: true });
  const [confirm, setConfirm] = useState(false);
  const tree = useMemo(() => {
    const kids = new Map<number | null, Emp[]>();
    for (const e of emps || []) { const k = e.manager_id && emps!.some((x) => x.id === e.manager_id) ? e.manager_id : null; kids.set(k, [...(kids.get(k) || []), e]); }
    return kids;
  }, [emps]);
  if (loading && !emps) return <Loading />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const fromEmp = emps?.find((e) => String(e.id) === from);
  const render = (parent: number | null, depth: number): React.ReactNode => (tree.get(parent) || []).map((e) => (
    <div key={e.id}>
      <div className="row" style={{ padding: '8px 0', paddingLeft: depth * 24, borderBottom: '1px solid #EEF2F6' }}>
        {depth > 0 && <span className="muted" aria-hidden>└</span>}
        <Avatar name={e.name} src={e.photo} size={30} />
        <div className="grow">
          <Link to={`/employees/${e.id}`} className="strong" style={{ color: 'var(--ink)' }}>{e.name}</Link>
          <div className="small muted">{e.role} · {e.emp_code}{e.status !== 'Active' ? ' · Inactive' : ''}</div>
        </div>
        <span className="small slate hide-mobile">{e.open_leads} open leads · {e.clients} clients</span>
      </div>
      {render(e.id, depth + 1)}
    </div>
  ));
  return (
    <div className="col gap16">
      <SectionTitle title="Users & hierarchy" lede="Reporting lines drive data visibility and approvals. Change someone's manager from their employee profile." actions={<Button to="/employees" icon="users">Manage employees</Button>} />
      <div className="grid g21" style={{ alignItems: 'start' }}>
        <Card title="Organisation chart">{emps?.length ? <div>{render(null, 0)}</div> : <Empty title="No employees yet" />}</Card>
        <Card title="Bulk reassignment" sub="Move open leads and clients from one person to another — e.g. before someone leaves">
          <div className="col gap12">
            <SelectInput label="Move work from" placeholder="Choose employee" value={from} onChange={(e) => setFrom(e.target.value)}
              options={(emps || []).filter((e) => e.open_leads + e.clients > 0).map((e) => ({ value: e.id, label: `${e.name} · ${e.open_leads} leads, ${e.clients} clients` }))} />
            <SelectInput label="To" placeholder="Choose employee" value={to} onChange={(e) => setTo(e.target.value)}
              options={(emps || []).filter((e) => e.status === 'Active' && String(e.id) !== from && ['executive', 'tl', 'manager', 'director', 'admin'].includes(e.base)).map((e) => ({ value: e.id, label: `${e.name} · ${e.role}` }))} />
            <Checkbox label={`Open leads${fromEmp ? ` (${fromEmp.open_leads})` : ''}`} checked={opts.leads} onChange={(v) => setOpts({ ...opts, leads: v })} />
            <Checkbox label={`Clients${fromEmp ? ` (${fromEmp.clients})` : ''}`} checked={opts.clients} onChange={(v) => setOpts({ ...opts, clients: v })} />
            <Button variant="primary" icon="swap" disabled={!data.canEdit || !from || !to || (!opts.leads && !opts.clients)} onClick={() => setConfirm(true)}>Reassign</Button>
            {!data.canEdit && <span className="small muted">Only Admin and Director can reassign in bulk.</span>}
          </div>
        </Card>
      </div>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} title="Reassign work?" confirmLabel="Reassign"
        message={`${fromEmp?.name}'s ${opts.leads ? 'open leads' : ''}${opts.leads && opts.clients ? ' and ' : ''}${opts.clients ? 'clients' : ''} will move to ${emps?.find((e) => String(e.id) === to)?.name}. They lose access immediately; history is kept.`}
        onConfirm={async () => {
          const r = await post('/settings/reassign', { from_user_id: Number(from), to_user_id: Number(to), ...opts });
          toast.success(`Moved ${r.leads} leads and ${r.clients} clients`); setFrom(''); setTo(''); reload();
        }} />
    </div>
  );
}
void get; void Icon;
