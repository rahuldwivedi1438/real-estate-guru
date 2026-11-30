// Platform settings (PRD §5.8): themes, reminders & grace period, roles, notifications, ticket statuses, gateway, GST, coupons, legal.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Page } from '../../layouts/Shell';
import { Banner, Button, Card, Checkbox, ConfirmDialog, ErrorState, IconButton, Loading, Modal, PageHeader, Pill, Segmented, SelectInput, TextArea, TextInput, Toggle, ToggleRow, useToast } from '../../components/ui';
import { Icon, type IconName } from '../../components/Icon';
import { del, get, post, put } from '../../lib/api';
import { useFetch } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { THEMES, ThemeSwatch, useSaCan } from './components';

type Section = 'themes' | 'reminders' | 'roles' | 'notifications' | 'tickets' | 'gateway' | 'gst' | 'providers' | 'legal';
const SECTIONS: [Section, string, IconName][] = [
  ['themes', 'Themes & colour patterns', 'theme'], ['reminders', 'Reminders & grace period', 'clock'], ['roles', 'Roles & access control', 'shield'],
  ['notifications', 'Notifications', 'bell'], ['tickets', 'Ticket status control', 'help'], ['gateway', 'Payment gateway (Razorpay)', 'card'],
  ['gst', 'GST, invoices & coupons', 'receipt'], ['providers', 'SMS (DLT) & email', 'mail'], ['legal', 'Legal & data retention', 'file'],
];
const CHANNELS = ['inapp', 'email', 'sms', 'whatsapp', 'push'] as const;
const CH_LABEL: Record<string, string> = { inapp: 'In-app', email: 'Email', sms: 'SMS', whatsapp: 'WhatsApp', push: 'Push' };
const EVENT_LABEL: Record<string, string> = { new_subscription: 'New subscription purchased', renewal: 'Renewal', payment_failed: 'Payment failed', plan_expiry: 'Plan expiry', new_ticket: 'New support ticket', ticket_reply: 'Ticket reply' };

export default function SaSettings() {
  const can = useSaCan(); const toast = useToast(); const { user } = useAuth();
  const isSuper = user?.role === 'Super Admin'; const editable = can('settings', 'edit');
  const [sp, setSp] = useSearchParams();
  const section = (sp.get('section') as Section) || 'themes';
  const { data, error, reload } = useFetch<any>('/sa/settings');
  const [s, setS] = useState<any>(null);
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data) { setS(structuredClone(data)); setDirty(new Set()); } }, [data]);
  const patch = (k: string, v: any) => { setS((x: any) => ({ ...x, [k]: v })); setDirty((d) => new Set(d).add(k)); };

  async function save() {
    if (!dirty.size) { toast.info('Nothing to save'); return; }
    setBusy(true);
    try { const body = Object.fromEntries([...dirty].map((k) => [k, s[k]])); await put('/sa/settings', body); toast.success('Settings saved'); reload(); }
    catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  }
  if (error) return <Page><ErrorState message={error} onRetry={reload} /></Page>;
  if (!s) return <Page><Loading /></Page>;
  const lockSA = !isSuper; // themes, reminders, grace — Super Admin only

  return (
    <Page>
      <PageHeader title="Settings" lede="Platform-wide controls; only Super Admin can change themes, reminders and grace period"
        actions={editable && section !== 'roles' && <Button variant="primary" icon="save" loading={busy} disabled={!dirty.size} onClick={save}>Save changes{dirty.size ? ` (${dirty.size})` : ''}</Button>} />
      <div className="sa-settings">
        <nav className="sa-settings-nav" aria-label="Settings sections">
          {SECTIONS.map(([k, l, ic]) => <button key={k} type="button" aria-current={section === k} onClick={() => setSp({ section: k })}><Icon name={ic} size={16} />{l}</button>)}
        </nav>
        <div className="col gap16">
          {section === 'themes' && <Card title="Customer themes & colour patterns" sub={`${s.customThemeCount} customers on a custom theme`}>
            <div className="col gap16">
              <div className="field">Default theme for all customers</div>
              <div className="sa-swatches">{THEMES.map((t) => <ThemeSwatch key={t.key} t={t} active={(s.default_theme || 'indigo') === t.key} onClick={() => !lockSA && patch('default_theme', t.key)} />)}</div>
              <div className="row wrap"><span className="field" style={{ marginRight: 8 }}>Light / dark mode</span>
                <Segmented value={s.theme_options.mode} onChange={(v) => !lockSA && patch('theme_options', { ...s.theme_options, mode: v })} options={[{ value: 'light', label: 'Light (customers can switch)' }, { value: 'lightonly', label: 'Light only' }, { value: 'dark', label: 'Dark only' }]} /></div>
              <ToggleRow title="Allow a different theme per customer" desc="Set on each customer's details page; customers without one use the default" checked={s.theme_options.perCustomer} disabled={lockSA} onChange={(v) => patch('theme_options', { ...s.theme_options, perCustomer: v })} />
              <ToggleRow title="Let customer Admins change their own theme" desc="Off: only Super Admin controls customer themes" checked={s.theme_options.adminsCanChange} disabled={lockSA} onChange={(v) => patch('theme_options', { ...s.theme_options, adminsCanChange: v })} />
              <Banner tone="gray">The default theme applies to every customer's web and mobile apps, login page and PDFs unless a customer-specific theme is set.</Banner>
            </div>
          </Card>}

          {section === 'reminders' && <>
            <Card title="Plan expiry reminders" sub="Sent to the customer's Admin and Directors" actions={!lockSA && <Button size="sm" icon="plus" onClick={() => patch('expiry_reminders', { ...s.expiry_reminders, days: [...s.expiry_reminders.days, 30].sort((a: number, b: number) => b - a) })}>Add reminder</Button>}>
              <div className="col gap12">
                {s.expiry_reminders.days.map((d: number, i: number) => (
                  <div key={i} className="row wrap sa-status-row">
                    <input className="input" type="number" min={0} max={90} style={{ width: 90 }} aria-label="Days before expiry" disabled={lockSA} value={d}
                      onChange={(e) => { const days = [...s.expiry_reminders.days]; days[i] = Number(e.target.value); patch('expiry_reminders', { ...s.expiry_reminders, days }); }} />
                    <span className="grow">{d === 0 ? 'On expiry day' : `day${d === 1 ? '' : 's'} before expiry`}</span>
                    {!lockSA && <IconButton icon="trash" label="Remove reminder" onClick={() => patch('expiry_reminders', { ...s.expiry_reminders, days: s.expiry_reminders.days.filter((_: number, k: number) => k !== i) })} />}
                  </div>
                ))}
                <div className="field">Channels</div>
                <div className="row wrap gap16">{(['inapp', 'email', 'sms', 'whatsapp'] as const).map((c) => <Checkbox key={c} label={CH_LABEL[c]} disabled={lockSA} checked={!!s.expiry_reminders.channels?.[c]} onChange={(v) => patch('expiry_reminders', { ...s.expiry_reminders, channels: { ...s.expiry_reminders.channels, [c]: v } })} />)}</div>
                <TextArea label="Message template" hint="Placeholders: {plan}, {date}" disabled={lockSA} value={s.expiry_reminders.template} onChange={(e) => patch('expiry_reminders', { ...s.expiry_reminders, template: e.target.value })} />
              </div>
            </Card>
            <Card title="Grace period control" sub="Applies to all customers">
              <div className="col gap12">
                <div className="row wrap">
                  <Segmented value={[7, 15, 30].includes(Number(s.grace_days)) ? String(s.grace_days) : 'custom'} onChange={(v) => !lockSA && v !== 'custom' && patch('grace_days', Number(v))}
                    options={[{ value: '7', label: '7 days' }, { value: '15', label: '15 days' }, { value: '30', label: '1 month' }, { value: 'custom', label: 'Custom' }]} />
                  <input className="input" type="number" min={0} max={90} style={{ width: 100 }} aria-label="Grace days" disabled={lockSA} value={s.grace_days} onChange={(e) => patch('grace_days', Number(e.target.value))} /> days
                </div>
                <Banner tone="info">During the grace period only Admin and Director can log in, read-only, and renew. After it ends only the renewal page is available.</Banner>
              </div>
            </Card>
            {lockSA && <Banner tone="warn">Only Super Admin can change themes, reminders and the grace period.</Banner>}
          </>}

          {section === 'roles' && <RolesSection editable={editable} />}

          {section === 'notifications' && <Card title="Notification management" sub="Turn each event on or off per channel">
            <div className="table-wrap inner" style={{ margin: 0 }}><table className="tbl sa-perm-grid">
              <thead><tr><th>Event</th>{CHANNELS.map((c) => <th key={c}>{CH_LABEL[c]}</th>)}</tr></thead>
              <tbody>{Object.entries(s.notification_events).map(([ev, chs]: [string, any]) => (
                <tr key={ev}><td className="strong">{EVENT_LABEL[ev] || ev}</td>
                  {CHANNELS.map((c) => <td key={c}><input type="checkbox" aria-label={`${EVENT_LABEL[ev]} via ${CH_LABEL[c]}`} disabled={!editable} checked={!!chs[c]} onChange={(e) => patch('notification_events', { ...s.notification_events, [ev]: { ...chs, [c]: e.target.checked } })} /></td>)}
                </tr>
              ))}</tbody>
            </table></div>
          </Card>}

          {section === 'tickets' && <>
            <Card title="Ticket status control" sub="Add, rename, reorder or deactivate statuses" actions={editable && <Button size="sm" icon="plus" onClick={() => patch('ticket_statuses', [...s.ticket_statuses, { name: 'New status', active: true }])}>Add status</Button>}>
              {s.ticket_statuses.map((st: any, i: number) => (
                <div key={i} className="sa-status-row">
                  <span className="muted small" style={{ width: 20 }}>{i + 1}</span>
                  <input className="input" style={{ maxWidth: 260 }} aria-label="Status name" disabled={!editable} value={st.name} onChange={(e) => { const a = [...s.ticket_statuses]; a[i] = { ...st, name: e.target.value }; patch('ticket_statuses', a); }} />
                  <span className="grow" />{!st.active && <Pill color="gray">Inactive</Pill>}
                  <Toggle label={`${st.name} active`} checked={st.active} disabled={!editable} onChange={(v) => { const a = [...s.ticket_statuses]; a[i] = { ...st, active: v }; patch('ticket_statuses', a); }} />
                  <IconButton icon="chevronDown" label="Move up" style={{ transform: 'rotate(180deg)' }} disabled={!editable || i === 0} onClick={() => { const a = [...s.ticket_statuses]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; patch('ticket_statuses', a); }} />
                  <IconButton icon="chevronDown" label="Move down" disabled={!editable || i === s.ticket_statuses.length - 1} onClick={() => { const a = [...s.ticket_statuses]; [a[i + 1], a[i]] = [a[i], a[i + 1]]; patch('ticket_statuses', a); }} />
                </div>
              ))}
            </Card>
            <Card title="SLA timers" sub="Hours to resolve, by priority">
              <div className="grid g4">{Object.entries(s.ticket_sla_hours).map(([p, hrs]) => (
                <TextInput key={p} label={p} type="number" min={1} disabled={!editable} value={hrs as number} onChange={(e) => patch('ticket_sla_hours', { ...s.ticket_sla_hours, [p]: Number(e.target.value) })} hint="hours" />
              ))}</div>
            </Card>
          </>}

          {section === 'gateway' && <Card title="Payment gateway" sub="Razorpay is the default gateway (final choice pending)">
            <div className="form-grid two">
              <SelectInput label="Provider" disabled={!editable} value={s.payment_gateway.provider} options={['Razorpay', 'Cashfree', 'PayU']} onChange={(e) => patch('payment_gateway', { ...s.payment_gateway, provider: e.target.value })} />
              <SelectInput label="Mode" disabled={!editable} value={s.payment_gateway.mode} options={['Test', 'Live']} onChange={(e) => patch('payment_gateway', { ...s.payment_gateway, mode: e.target.value })} />
              <TextInput label="Key ID" disabled={!editable} value={s.payment_gateway.key_id} onChange={(e) => patch('payment_gateway', { ...s.payment_gateway, key_id: e.target.value })} />
              <TextInput label="Key secret" type="password" disabled={!editable} placeholder="•••••••• (stored in the secrets vault)" value={s.payment_gateway.key_secret || ''} onChange={(e) => patch('payment_gateway', { ...s.payment_gateway, key_secret: e.target.value })} hint="Never shown again after saving" />
            </div>
            <div className="mt16"><Banner tone="info">Card data is handled only by the PCI-DSS compliant gateway; the platform stores tokens, never card numbers. Autopay uses UPI AutoPay / card mandates with pre-debit notification.</Banner></div>
          </Card>}

          {section === 'gst' && <>
            <Card title="GST & invoices">
              <div className="form-grid">
                <TextInput label="GST %" type="number" min={0} max={28} disabled={!editable} value={s.gst_pct} onChange={(e) => patch('gst_pct', Number(e.target.value))} hint="Added at checkout; prices are exclusive of GST" />
                <TextInput label="Invoice number prefix" disabled={!editable} value={s.invoice_prefix} onChange={(e) => patch('invoice_prefix', e.target.value)} hint="e.g. REG/26-27/0001" />
              </div>
            </Card>
            <Card title="Coupon codes" actions={editable && <Button size="sm" icon="plus" onClick={() => patch('coupons', [...s.coupons, { code: '', pct: 10, active: true }])}>Add coupon</Button>}>
              {!s.coupons.length && <div className="muted">No coupons yet.</div>}
              {s.coupons.map((c: any, i: number) => (
                <div key={i} className="sa-status-row">
                  <input className="input" style={{ maxWidth: 200, textTransform: 'uppercase' }} aria-label="Coupon code" placeholder="CODE" disabled={!editable} value={c.code} onChange={(e) => { const a = [...s.coupons]; a[i] = { ...c, code: e.target.value.toUpperCase() }; patch('coupons', a); }} />
                  <input className="input" style={{ width: 90 }} type="number" min={1} max={100} aria-label="Discount percent" disabled={!editable} value={c.pct} onChange={(e) => { const a = [...s.coupons]; a[i] = { ...c, pct: Number(e.target.value) }; patch('coupons', a); }} /> % off
                  <span className="grow" />
                  <Toggle label={`${c.code} active`} checked={c.active} disabled={!editable} onChange={(v) => { const a = [...s.coupons]; a[i] = { ...c, active: v }; patch('coupons', a); }} />
                  {editable && <IconButton icon="trash" label="Remove coupon" onClick={() => patch('coupons', s.coupons.filter((_: any, k: number) => k !== i))} />}
                </div>
              ))}
            </Card>
          </>}

          {section === 'providers' && <Card title="SMS (DLT) & email providers" sub="Platform SMS goes through a DLT-registered provider with approved headers">
            <div className="form-grid two">
              <TextInput label="SMS provider" disabled={!editable} value={s.providers.smsProvider} onChange={(e) => patch('providers', { ...s.providers, smsProvider: e.target.value })} />
              <TextInput label="Sender header" disabled={!editable} value={s.providers.smsSender} onChange={(e) => patch('providers', { ...s.providers, smsSender: e.target.value })} />
              <TextInput label="DLT entity ID" disabled={!editable} value={s.providers.dltEntityId} onChange={(e) => patch('providers', { ...s.providers, dltEntityId: e.target.value })} />
              <TextInput label="Email from address" type="email" disabled={!editable} value={s.providers.emailFrom} onChange={(e) => patch('providers', { ...s.providers, emailFrom: e.target.value })} />
              <div className="spanall"><ToggleRow title="WhatsApp OTP fallback" desc="Send OTP on WhatsApp when SMS fails" checked={!!s.providers.whatsappEnabled} disabled={!editable} onChange={(v) => patch('providers', { ...s.providers, whatsappEnabled: v })} /></div>
            </div>
          </Card>}

          {section === 'legal' && <Card title="Legal documents & data retention">
            <div className="form-grid two">
              <TextInput label="Terms of Service version" disabled={!editable} value={s.legal.tosVersion} onChange={(e) => patch('legal', { ...s.legal, tosVersion: e.target.value, updatedAt: new Date().toISOString().slice(0, 10) })} />
              <TextInput label="Privacy Policy version" disabled={!editable} value={s.legal.privacyVersion} onChange={(e) => patch('legal', { ...s.legal, privacyVersion: e.target.value, updatedAt: new Date().toISOString().slice(0, 10) })} />
              <TextInput label="Data Processing Agreement version" disabled={!editable} value={s.legal.dpaVersion} onChange={(e) => patch('legal', { ...s.legal, dpaVersion: e.target.value, updatedAt: new Date().toISOString().slice(0, 10) })} />
              <TextInput label="Acceptable-use policy version" disabled={!editable} value={s.legal.aupVersion} onChange={(e) => patch('legal', { ...s.legal, aupVersion: e.target.value, updatedAt: new Date().toISOString().slice(0, 10) })} />
              <TextInput label="Keep tenant data after expiry (days)" type="number" min={0} disabled={!editable} value={s.data_retention_days} onChange={(e) => patch('data_retention_days', Number(e.target.value))} hint="Then deleted; tenants can request a full export first (DPDP Act)" />
            </div>
          </Card>}
        </div>
      </div>
    </Page>
  );
}

const ROLE_ACTIONS = ['view', 'add', 'edit', 'delete', 'export'];
const MOD_LABEL: Record<string, string> = { dashboard: 'Dashboard', customers: 'Customers', plans: 'Plans & pricing', payments: 'Payments & invoices', tickets: 'Tickets', users: 'Platform users', settings: 'Settings' };
function RolesSection({ editable }: { editable: boolean }) {
  const toast = useToast();
  const { data, reload } = useFetch<any>('/sa/roles');
  const [edit, setEdit] = useState<any>(null); const [busy, setBusy] = useState(false); const [delRole, setDelRole] = useState<any>(null);
  async function save() {
    if (!edit.name.trim()) { toast.error('Enter a role name'); return; }
    setBusy(true);
    try { if (edit.id) await put(`/sa/roles/${edit.id}`, edit); else await post('/sa/roles', edit); toast.success('Role saved'); setEdit(null); reload(); }
    catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  }
  if (!data) return <Loading />;
  return (
    <>
      <Card title="Platform roles" sub="Module-level view / add / edit / delete / export" actions={editable && <Button size="sm" icon="plus" onClick={() => setEdit({ name: '', permissions: {} })}>Add role</Button>} flush>
        <div className="table-wrap inner" style={{ margin: 0 }}><table className="tbl">
          <thead><tr><th>Role</th><th>Users</th><th>Access</th><th /></tr></thead>
          <tbody>{data.roles.map((r: any) => (
            <tr key={r.id}>
              <td className="strong">{r.name}{r.is_system ? <span className="muted small"> · system</span> : null}</td><td>{r.users}</td>
              <td className="small slate">{r.is_system ? 'Full access to everything' : data.modules.filter((m: string) => r.permissions[m]?.length).map((m: string) => MOD_LABEL[m]).join(', ') || 'No access'}</td>
              <td className="actions">{editable && !r.is_system && <><IconButton icon="edit" label={`Edit ${r.name}`} onClick={() => setEdit({ ...r, permissions: { ...r.permissions } })} /><IconButton icon="trash" label={`Delete ${r.name}`} onClick={() => setDelRole(r)} /></>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </Card>
      <Modal open={!!edit} onClose={() => setEdit(null)} size="lg" title={edit?.id ? `Edit role · ${edit?.name}` : 'Add platform role'}
        footer={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={save}>Save role</Button></>}>
        {edit && <>
          <TextInput label="Role name" required value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="e.g. Sales ops" />
          <div className="table-wrap"><table className="tbl sa-perm-grid">
            <thead><tr><th>Module</th>{ROLE_ACTIONS.map((a) => <th key={a}>{a[0].toUpperCase() + a.slice(1)}</th>)}</tr></thead>
            <tbody>{data.modules.map((m: string) => (
              <tr key={m}><td className="strong">{MOD_LABEL[m]}</td>{ROLE_ACTIONS.map((a) => {
                const on = (edit.permissions[m] || []).includes(a);
                return <td key={a}><input type="checkbox" aria-label={`${MOD_LABEL[m]} ${a}`} checked={on} onChange={(e) => {
                  let list: string[] = edit.permissions[m] || [];
                  list = e.target.checked ? [...new Set([...list, a, 'view'])] : list.filter((x) => x !== a && (a !== 'view'));
                  setEdit({ ...edit, permissions: { ...edit.permissions, [m]: list } });
                }} /></td>;
              })}</tr>
            ))}</tbody>
          </table></div>
          <div className="small muted">Turning off View removes every action for that module.</div>
        </>}
      </Modal>
      <ConfirmDialog open={!!delRole} onClose={() => setDelRole(null)} title={`Delete role ${delRole?.name}?`} danger confirmLabel="Delete role"
        message="Users must be moved to another role first." onConfirm={async () => { await del(`/sa/roles/${delRole.id}`); toast.success('Role deleted'); reload(); }} />
    </>
  );
}
void get;
