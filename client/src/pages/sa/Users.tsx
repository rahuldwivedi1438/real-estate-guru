// Platform users (PRD §5.2) and the role permission overview.
import { useEffect, useState } from 'react';
import { Page } from '../../layouts/Shell';
import { Button, Card, ConfirmDialog, Empty, ErrorState, IconButton, Loading, Menu, Modal, PageHeader, Person, Pill, SelectInput, TextInput, useToast } from '../../components/ui';
import { Icon } from '../../components/Icon';
import { useFetch } from '../../lib/hooks';
import { del, post, put } from '../../lib/api';
import { date } from '../../lib/format';
import { statusColor } from '../../lib/meta';
import { useAuth } from '../../lib/auth';
import { fieldErrors, useSaCan } from './components';

const MOD_LABEL: Record<string, string> = { dashboard: 'Dashboard', customers: 'Customers', plans: 'Plans & pricing', payments: 'Payments & invoices', tickets: 'Tickets', users: 'Platform users', settings: 'Settings' };
function agoMs(ms: number) {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 120) return 'Just now'; if (s < 3600) return `${Math.floor(s / 60)} min ago`; if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 172800) return 'Yesterday'; return date(new Date(ms).toISOString().slice(0, 10));
}
export const permSummary = (acts: string[] = []) => (acts.length >= 5 ? 'All' : acts.length ? acts.map((a) => a[0].toUpperCase() + a.slice(1)).join(', ') : '—');

export default function SaUsers() {
  const can = useSaCan(); const toast = useToast(); const { user } = useAuth();
  const users = useFetch<any[]>('/sa/users');
  const roles = useFetch<any>('/sa/roles');
  const [form, setForm] = useState<{ open: boolean; u?: any }>({ open: false });
  const [confirm, setConfirm] = useState<any>(null);

  async function toggle(u: any) {
    try { await post(`/sa/users/${u.id}/status`, { status: u.status === 'Active' ? 'Inactive' : 'Active' }); toast.success(u.status === 'Active' ? `${u.name} deactivated` : `${u.name} reactivated`); users.reload(); }
    catch (e: any) { toast.error(e.message); }
  }

  return (
    <Page>
      <PageHeader title="Platform" accent="users" lede="Internal Real eState Guru team and their access"
        actions={can('users', 'add') && <Button variant="primary" icon="plus" onClick={() => setForm({ open: true })}>Add user</Button>} />
      {users.error ? <ErrorState message={users.error} onRetry={users.reload} /> : !users.data ? <Loading /> : (
        <div className="table-wrap">
          {!users.data.length ? <Empty icon="users" title="No platform users" /> : <table className="tbl">
            <thead><tr><th>User</th><th>Emp ID</th><th>Designation</th><th>Mobile</th><th>Platform role</th><th>Status</th><th>Last active</th><th /></tr></thead>
            <tbody>{users.data.map((u) => (
              <tr key={u.id}>
                <td><Person name={u.name} sub={u.email} src={u.photo} /></td>
                <td>{u.emp_code}</td><td>{u.designation || '—'}</td><td className="nowrap">{u.mobile}</td>
                <td><Pill color={u.role === 'Super Admin' ? 'purple' : 'indigo'} dot={false}>{u.role}</Pill></td>
                <td><Pill color={statusColor(u.status)}>{u.status === 'Inactive' ? 'Deactivated' : u.status}</Pill></td>
                <td className="nowrap">{u.last_seen ? agoMs(u.last_seen) : 'Never'}</td>
                <td className="actions">
                  {can('users', 'edit') && <IconButton icon="edit" label={`Edit ${u.name}`} onClick={() => setForm({ open: true, u })} />}
                  {u.id !== user?.id && (can('users', 'edit') || can('users', 'delete')) && <Menu trigger={(o) => <IconButton icon="more" label="More" onClick={o} />}>
                    {(close) => <>
                      {can('users', 'edit') && <button type="button" onClick={() => { close(); toggle(u); }}><Icon name={u.status === 'Active' ? 'lock' : 'refresh'} size={16} />{u.status === 'Active' ? 'Deactivate' : 'Reactivate'}</button>}
                      {can('users', 'delete') && <button type="button" style={{ color: '#B91C1C' }} onClick={() => { close(); setConfirm(u); }}><Icon name="trash" size={16} />Delete</button>}
                    </>}
                  </Menu>}
                </td>
              </tr>
            ))}</tbody>
          </table>}
        </div>
      )}

      <Card title="Platform role permissions" sub="Edit roles in Settings → Roles & access control" actions={can('settings') && <Button size="sm" variant="ghost" to="/sa/settings?section=roles">Manage roles</Button>} flush>
        {!roles.data ? <Loading /> : <div className="table-wrap inner" style={{ margin: 0 }}><table className="tbl sa-perm-grid">
          <thead><tr><th>Module</th>{roles.data.roles.map((r: any) => <th key={r.id}>{r.name}</th>)}</tr></thead>
          <tbody>{roles.data.modules.map((m: string) => (
            <tr key={m}><td className="strong">{MOD_LABEL[m] || m}</td>{roles.data.roles.map((r: any) => <td key={r.id}>{r.is_system ? 'All' : permSummary(r.permissions[m])}</td>)}</tr>
          ))}</tbody>
        </table></div>}
      </Card>

      <UserForm open={form.open} u={form.u} roles={roles.data?.roles || []} onClose={() => setForm({ open: false })} onSaved={users.reload} />
      <ConfirmDialog open={!!confirm} onClose={() => setConfirm(null)} title={`Delete ${confirm?.name}?`} danger confirmLabel="Delete user"
        message="The user is removed from the team and logged out. Their open tickets become unassigned. History is kept."
        onConfirm={async () => { await del(`/sa/users/${confirm.id}`); toast.success('User deleted'); users.reload(); }} />
    </Page>
  );
}

function UserForm({ open, u, roles, onClose, onSaved }: { open: boolean; u?: any; roles: any[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<Record<string, string>>({}); const [errs, setErrs] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setErrs({}); setF({ name: u?.name || '', emp_code: u?.emp_code || '', email: u?.email || '', mobile: u?.mobile || '', designation: u?.designation || '', role_id: String(u?.role_id || '') }); } }, [open, u]);
  const set = (k: string) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function save() {
    setBusy(true);
    try { if (u) await put(`/sa/users/${u.id}`, f); else await post('/sa/users', f); toast.success(u ? 'User updated' : 'User added — they can log in with mobile OTP'); onSaved(); onClose(); }
    catch (e: any) { setErrs(fieldErrors(e)); toast.error(e.message); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title={u ? 'Edit platform user' : 'Add platform user'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={save}>{u ? 'Save changes' : 'Add user'}</Button></>}>
      <div className="form-grid two">
        <TextInput label="Full name" required value={f.name || ''} onChange={set('name')} error={errs.name} />
        <TextInput label="Employee ID" value={f.emp_code || ''} onChange={set('emp_code')} hint={u ? undefined : 'Leave blank to auto-generate'} error={errs.emp_code} />
        <TextInput label="Email" type="email" required value={f.email || ''} onChange={set('email')} error={errs.email} />
        <TextInput label="Mobile" type="tel" required value={f.mobile || ''} onChange={set('mobile')} error={errs.mobile} hint="Used for OTP login" />
        <TextInput label="Designation" value={f.designation || ''} onChange={set('designation')} placeholder="e.g. Support lead" />
        <SelectInput label="Platform role" required value={f.role_id || ''} onChange={set('role_id')} placeholder="Pick a role" options={roles.map((r) => ({ value: r.id, label: r.name }))} error={errs.role_id} />
      </div>
    </Modal>
  );
}
