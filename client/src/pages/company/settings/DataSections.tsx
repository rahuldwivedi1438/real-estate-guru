// Settings → Data export & backup, Theme, Security, Audit log, Recycle bin.
import { useState } from 'react';
import { download, post } from '../../../lib/api';
import { useFetch, useDebounced } from '../../../lib/hooks';
import { useMeta } from '../../../lib/meta';
import { useAuth } from '../../../lib/auth';
import { date, dateTime } from '../../../lib/format';
import { Banner, Button, Card, Empty, ErrorState, Loading, Pagination, Pill, SearchInput, SelectInput, TextInput, Toggle, ToggleRow, useToast } from '../../../components/ui';
import { ReadOnlyNote, SectionTitle, useSaveSection, useSettings } from './common';

export function BackupSection() {
  const { data, setData } = useSettings(); const { save, busy } = useSaveSection();
  const toast = useToast();
  const [b, setB] = useState<any>({ enabled: true, frequency: 'Monthly', recipients: 'admin,director', passwordProtect: true, ...data.settings.backup });
  const [running, setRunning] = useState(false);
  const logs = useFetch<any[]>('/settings/data-logs');
  const { meta } = useMeta();
  const { user } = useAuth();
  const ro = !data.canEdit;
  const emails = (meta?.employees || []).filter((e) => ['admin', 'director'].includes(e.base) && e.status === 'Active').map((e) => e.name).join(', ');
  async function runNow() {
    setRunning(true);
    try {
      await download('/settings/backup/leads', undefined, 'leads-backup.csv');
      await download('/settings/backup/clients', undefined, 'clients-backup.csv');
      const r = await post('/settings/backup/run');
      setData({ ...data, settings: { ...data.settings, backup: { ...data.settings.backup, lastRun: r.lastRun } } });
      setB({ ...b, lastRun: r.lastRun });
      toast.success('Backup downloaded — leads and clients CSV'); logs.reload();
    } catch (e: any) { toast.error(e.message); } finally { setRunning(false); }
  }
  return (
    <div className="col gap16">
      <SectionTitle title="Data export & backup" lede="Scheduled export of leads and clients to Admin and Director emails"
        actions={<>{!ro && <Button variant="primary" icon="save" loading={busy} onClick={() => save('backup', { backup: b })}>Save changes</Button>}</>} />
      <ReadOnlyNote />
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <Card title="Scheduled lead & client backup">
          <div className="col gap16">
            <ToggleRow title="Scheduled backup" desc="Sent as an attachment or a time-limited secure link" checked={!!b.enabled} disabled={ro} onChange={(v) => setB({ ...b, enabled: v })} />
            <div className="field">Frequency
              <div className="row wrap" style={{ gap: 16 }}>
                {['Daily', 'Every 2 weeks', 'Monthly'].map((f) => (
                  <label key={f} className="check"><input type="radio" name="freq" checked={b.frequency === f} disabled={ro || !b.enabled} onChange={() => setB({ ...b, frequency: f })} />{f}</label>
                ))}
              </div>
            </div>
            <TextInput label="Send to" value={emails || 'Admin and Directors'} disabled hint="All active Admin and Director users" />
            <ToggleRow title="Password-protect attachments" desc="Recommended. Password is sent separately by SMS." checked={!!b.passwordProtect} disabled={ro} onChange={(v) => setB({ ...b, passwordProtect: v })} />
            {!b.passwordProtect && <Banner tone="warn">Unprotected exports can be opened by anyone who gets the email.</Banner>}
          </div>
        </Card>
        <Card title="Back up now" sub={b.lastRun ? `Last backup ${dateTime(b.lastRun)}` : 'No backup taken yet'}>
          <div className="col gap12">
            <div className="slate">Download every lead and client in your company as CSV. Exports are logged with who, when and how many records.</div>
            <Button icon="download" loading={running} disabled={!['admin', 'director'].includes(user?.base || '')} onClick={runNow}>Download leads & clients</Button>
          </div>
        </Card>
      </div>
      <Card title="Import & export history" flush>
        {logs.loading && !logs.data ? <Loading /> : !logs.data?.length ? <Empty icon="download" title="No imports or exports yet" /> : (
          <div className="table-wrap" style={{ border: 'none', boxShadow: 'none', borderRadius: 0 }}>
            <table className="tbl"><thead><tr><th>When</th><th>Type</th><th>Module</th><th>Records</th><th>File</th><th>By</th></tr></thead>
              <tbody>{logs.data.map((l) => (
                <tr key={l.id}><td className="nowrap">{dateTime(l.created_at)}</td><td><Pill color={l.kind === 'import' ? 'blue' : 'violet'}>{l.kind === 'import' ? 'Import' : 'Export'}</Pill></td>
                  <td>{l.module}</td><td className="num">{Number(l.records).toLocaleString('en-IN')}</td><td className="small">{l.file_name}</td><td>{l.by_name}</td></tr>
              ))}</tbody></table>
          </div>
        )}
      </Card>
    </div>
  );
}

const THEMES: Record<string, [string, string]> = { indigo: ['Guru Indigo', '#6A3BF0'], ocean: ['Ocean Blue', '#0E7490'], emerald: ['Emerald', '#047857'], sunset: ['Sunset', '#C2410C'], maroon: ['Royal Maroon', '#9F1239'], graphite: ['Graphite', '#334155'] };
export function ThemeSection() {
  const { data } = useSettings();
  const t = THEMES[data.company.theme] || THEMES.indigo;
  return (
    <div className="col gap16">
      <SectionTitle title="Theme" lede="Set by the Real eState Guru platform team" />
      <Card>
        <div className="row gap16 wrap">
          <span style={{ width: 56, height: 56, borderRadius: 14, background: t[1] }} aria-hidden />
          <div className="grow"><div className="strong" style={{ fontSize: 16 }}>{t[0]}</div><div className="slate small">Brand colour on the app, login screen and PDFs · Light mode</div></div>
          <Pill color="violet">Set by platform</Pill>
        </div>
        <div className="mt16"><Banner tone="info">Want a different colour or your logo on the login page? Raise a support ticket and the platform team will apply it.</Banner></div>
      </Card>
    </div>
  );
}

export function SecuritySection() {
  const { data } = useSettings(); const { save, busy } = useSaveSection();
  const [s, setS] = useState<any>({ sessionTimeoutMin: 30, deviceBinding: false, ipRestriction: '', directorImpersonation: false, ...data.settings.security });
  const ro = !data.isAdmin;
  return (
    <div className="col gap16">
      <SectionTitle title="Security" lede="Sessions, devices and impersonation" actions={!ro && <Button variant="primary" icon="save" loading={busy} onClick={() => save('security', { security: s })}>Save changes</Button>} />
      {ro && <Banner tone="gray" icon="lock">Only the company Admin can change security settings.</Banner>}
      <Card>
        <div className="col gap16">
          <div className="form-grid two">
            <TextInput label="Web session timeout (minutes)" type="number" min={5} max={720} value={s.sessionTimeoutMin} disabled={ro} onChange={(e) => setS({ ...s, sessionTimeoutMin: Number(e.target.value) })} hint="Users are logged out after this much inactivity. Mobile apps stay signed in for 30 days." />
            <TextInput label="IP allow-list (optional)" value={s.ipRestriction} disabled={ro} placeholder="e.g. 103.21.58.0/24, 49.36.12.4" onChange={(e) => setS({ ...s, ipRestriction: e.target.value })} hint="Leave blank to allow any network" />
          </div>
          <ToggleRow title="Bind each employee to one mobile device" desc="Prevents attendance proxying from another phone" checked={!!s.deviceBinding} disabled={ro} onChange={(v) => setS({ ...s, deviceBinding: v })} />
          <ToggleRow title="Allow Directors to log in as employees" desc="Admins can always do this. Every action is logged with both names." checked={!!s.directorImpersonation} disabled={ro} onChange={(v) => setS({ ...s, directorImpersonation: v })} />
        </div>
      </Card>
    </div>
  );
}

const ACTION_LABEL: Record<string, string> = { login: 'Logged in', logout: 'Logged out', update_settings: 'Changed settings', permission_change: 'Changed permissions', impersonate_start: 'Started impersonation', impersonate_end: 'Ended impersonation', export: 'Exported', bulk_reassign: 'Bulk reassigned', restore: 'Restored' };
export function AuditSection() {
  const { meta } = useMeta();
  const [f, setF] = useState({ action: '', entity: '', actor: '', from: '', to: '', q: '', page: 1 });
  const q = useDebounced(f.q, 300);
  const res = useFetch<any>('/settings/audit', { ...f, q, pageSize: 25 });
  const set = (k: string, v: string | number) => setF({ ...f, [k]: v, ...(k !== 'page' ? { page: 1 } : {}) });
  return (
    <div className="col gap16">
      <SectionTitle title="Audit log" lede="Every create, update, delete, export, login, impersonation and permission change — read-only" />
      <Card>
        <div className="row wrap" style={{ alignItems: 'flex-end' }}>
          <SearchInput value={f.q} onChange={(v) => set('q', v)} placeholder="Search user or details" style={{ width: 240 }} />
          <SelectInput label="Action" placeholder="All actions" value={f.action} onChange={(e) => set('action', e.target.value)} options={(res.data?.actions || []).map((a: string) => ({ value: a, label: ACTION_LABEL[a] || a.replace(/_/g, ' ') }))} />
          <SelectInput label="Record" placeholder="All records" value={f.entity} onChange={(e) => set('entity', e.target.value)} options={res.data?.entities || []} />
          <SelectInput label="User" placeholder="Everyone" value={f.actor} onChange={(e) => set('actor', e.target.value)} options={(meta?.employees || []).map((e) => ({ value: e.id, label: e.name }))} />
          <TextInput label="From" type="date" value={f.from} onChange={(e) => set('from', e.target.value)} />
          <TextInput label="To" type="date" value={f.to} onChange={(e) => set('to', e.target.value)} />
        </div>
      </Card>
      {res.error ? <ErrorState message={res.error} onRetry={res.reload} /> : (
        <div className="table-wrap">
          {res.loading && !res.data ? <Loading /> : !res.data?.items.length ? <Empty icon="shield" title="No matching activity" /> : (
            <table className="tbl">
              <thead><tr><th>When</th><th>User</th><th>Action</th><th>Record</th><th>Details</th><th>IP</th></tr></thead>
              <tbody>{res.data.items.map((a: any) => (
                <tr key={a.id}>
                  <td className="nowrap">{dateTime(a.created_at)}</td>
                  <td><div className="cell-main">{a.actor_name}</div>{a.impersonator_name && <div className="cell-sub">via {a.impersonator_name} (impersonating)</div>}</td>
                  <td>{ACTION_LABEL[a.action] || a.action.replace(/_/g, ' ')}</td>
                  <td>{a.entity}{a.entity_id ? ` #${a.entity_id}` : ''}</td>
                  <td className="small slate" style={{ maxWidth: 360, wordBreak: 'break-word' }}>{summarize(a.details)}</td>
                  <td className="small muted">{a.ip || '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
          {res.data && <Pagination page={res.data.page} pageSize={res.data.pageSize} total={res.data.total} onPage={(p) => set('page', p)} />}
        </div>
      )}
    </div>
  );
}
function summarize(d?: string | null) {
  if (!d) return '—';
  try { const o = JSON.parse(d); return Array.isArray(o) ? o.join(', ') : Object.entries(o).filter(([k]) => k !== 'before').map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v).slice(0, 80) : v}`).join(' · '); } catch { return d; }
}

const TYPE_LABEL: Record<string, string> = { projects: 'Project', leads: 'Lead', clients: 'Client', employees: 'Employee' };
export function RecycleSection() {
  const { data } = useSettings();
  const toast = useToast();
  const res = useFetch<any[]>(data.isAdmin ? '/settings/recycle' : null);
  if (!data.isAdmin) return <div className="col gap16"><SectionTitle title="Recycle bin" /><Banner tone="gray" icon="lock">Only the company Admin can restore deleted records.</Banner></div>;
  return (
    <div className="col gap16">
      <SectionTitle title="Recycle bin" lede="Deleted projects, leads, clients and employees are kept for 30 days, then purged" />
      {res.error ? <ErrorState message={res.error} onRetry={res.reload} /> : res.loading && !res.data ? <Loading /> : !res.data?.length ? <Card><Empty icon="trash" title="Recycle bin is empty">Nothing has been deleted in the last 30 days.</Empty></Card> : (
        <div className="table-wrap">
          <table className="tbl">
            <thead><tr><th>Record</th><th>Type</th><th>Deleted</th><th>Purged on</th><th aria-label="Actions" /></tr></thead>
            <tbody>{res.data.map((x) => (
              <tr key={`${x.type}${x.id}`}><td className="cell-main">{x.label}</td><td>{TYPE_LABEL[x.type]}</td><td>{dateTime(x.deleted_at)}</td><td>{date(x.purge_on)}</td>
                <td className="actions"><Button size="sm" icon="refresh" onClick={async () => { try { await post(`/settings/recycle/${x.type}/${x.id}/restore`); toast.success(`${x.label} restored`); res.reload(); } catch (e: any) { toast.error(e.message); } }}>Restore</Button></td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}
void Toggle;
