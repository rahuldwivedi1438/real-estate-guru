// Settings → Finance access, Notification control, Company social links, Message templates.
import { useState } from 'react';
import { Button, Card, IconButton, TextArea, TextInput, Toggle } from '../../../components/ui';
import { ReadOnlyNote, SectionTitle, useSaveSection, useSettings } from './common';

const ROLE_BASES: [string, string][] = [['admin', 'Admin'], ['director', 'Director'], ['manager', 'Manager'], ['tl', 'Team Leader'], ['executive', 'Sales Executive'], ['hr', 'Reception / HR']];

export function FinanceSection() {
  const { data } = useSettings(); const { save, busy } = useSaveSection();
  const [fa, setFa] = useState<{ roles: string[]; edit: string[]; share: string[] }>({ ...{ roles: [], edit: [], share: [] }, ...data.settings.financeAccess });
  const ro = !data.canEdit;
  const flip = (k: 'roles' | 'edit' | 'share', b: string, v: boolean) => {
    const next = { ...fa, [k]: v ? [...new Set([...fa[k], b])] : fa[k].filter((x) => x !== b) };
    if (k !== 'roles' && v) next.roles = [...new Set([...next.roles, b])];
    if (k === 'roles' && !v) { next.edit = next.edit.filter((x) => x !== b); next.share = next.share.filter((x) => x !== b); }
    setFa(next);
  };
  return (
    <div className="col gap16">
      <SectionTitle title="Finance access" lede="Who can view, edit and share a client's payment schedule, receipts and statement" actions={!ro && <Button variant="primary" icon="save" loading={busy} onClick={() => save('finance', { financeAccess: fa })}>Save changes</Button>} />
      <ReadOnlyNote />
      <Card flush>
        <div className="table-wrap" style={{ border: 'none', boxShadow: 'none', borderRadius: 0 }}>
          <table className="tbl">
            <thead><tr><th>Role</th><th className="center">View</th><th className="center">Edit (schedule, receipts)</th><th className="center">Share statement</th></tr></thead>
            <tbody>
              {ROLE_BASES.map(([b, l]) => (
                <tr key={b}>
                  <td className="strong">{l}</td>
                  {(['roles', 'edit', 'share'] as const).map((k) => (
                    <td key={k} className="center"><input type="checkbox" aria-label={`${l} ${k}`} disabled={ro || b === 'admin'} checked={b === 'admin' || fa[k].includes(b)} onChange={(e) => flip(k, b, e.target.checked)} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="small muted" style={{ padding: '12px 20px' }}>Data scope still applies — a Manager sees finance only for clients in their team.</div>
      </Card>
    </div>
  );
}

const EVENTS: [string, string][] = [
  ['lead_assigned', 'Lead assigned'], ['followup_due', 'Follow-up due'], ['token_received', 'Lead converted to client (token received)'], ['payment_due', 'Payment due / received / overdue'],
  ['leave_request', 'Leave requests & decisions'], ['expense_request', 'Expense requests & decisions'], ['attendance_missing', 'Attendance not marked'], ['plan_expiry', 'Plan expiry'], ['ticket_update', 'Support ticket updates'],
];
const CHANNELS: [string, string][] = [['inapp', 'In-app'], ['push', 'Push'], ['email', 'Email'], ['whatsapp', 'WhatsApp']];

export function NotificationSection() {
  const { data } = useSettings(); const { save, busy } = useSaveSection();
  const [nc, setNc] = useState<Record<string, Record<string, boolean>>>(JSON.parse(JSON.stringify(data.settings.notificationControl || {})));
  const [rd] = useState<{ payments: number[]; followups: number[] }>({ payments: [7, 1, 0, -1], followups: [60, 15], ...data.settings.reminderDays });
  const [payTxt, setPayTxt] = useState(rd.payments.join(', '));
  const [fuTxt, setFuTxt] = useState(rd.followups.join(', '));
  const ro = !data.canEdit;
  const parse = (t: string) => t.split(',').map((x) => Number(x.trim())).filter((x) => !Number.isNaN(x));
  return (
    <div className="col gap16">
      <SectionTitle title="Notification control" lede="Which events notify people, and on which channel" actions={!ro && <Button variant="primary" icon="save" loading={busy} onClick={() => save('notifications', { notificationControl: nc, reminderDays: { ...rd, payments: parse(payTxt), followups: parse(fuTxt) } })}>Save changes</Button>} />
      <ReadOnlyNote />
      <Card flush>
        <div className="table-wrap" style={{ border: 'none', boxShadow: 'none', borderRadius: 0 }}>
          <table className="tbl">
            <thead><tr><th>Event</th>{CHANNELS.map(([k, l]) => <th key={k} className="center">{l}</th>)}</tr></thead>
            <tbody>
              {EVENTS.map(([e, l]) => (
                <tr key={e}>
                  <td className="strong">{l}</td>
                  {CHANNELS.map(([c]) => (
                    <td key={c} className="center"><Toggle checked={!!nc[e]?.[c]} disabled={ro} label={`${l} by ${c}`} onChange={(v) => setNc({ ...nc, [e]: { ...(nc[e] || {}), [c]: v } })} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="small muted" style={{ padding: '12px 20px' }}>Notifications go to the people involved and their reporting chain. WhatsApp uses approved Business API templates once connected.</div>
      </Card>
      <Card title="Reminder timings">
        <div className="form-grid two">
          <TextInput label="Client dues — days before due date" value={payTxt} disabled={ro} onChange={(e) => setPayTxt(e.target.value)} hint="Comma-separated. 0 = on the due date, −1 = one day overdue" />
          <TextInput label="Follow-ups — minutes before" value={fuTxt} disabled={ro} onChange={(e) => setFuTxt(e.target.value)} hint="Comma-separated, e.g. 60, 15" />
        </div>
      </Card>
    </div>
  );
}

export function LinksSection() {
  const { data } = useSettings(); const { save, busy } = useSaveSection();
  const [links, setLinks] = useState(data.settings.links.map((l) => ({ ...l })));
  const ro = !data.canEdit;
  return (
    <div className="col gap16">
      <SectionTitle title="Company social links" lede="Picked from when sharing company links with leads and clients" actions={!ro && <Button variant="primary" icon="save" loading={busy} onClick={() => save('links', { links })}>Save changes</Button>} />
      <ReadOnlyNote />
      <Card title="Links" actions={!ro && <Button size="sm" icon="plus" onClick={() => setLinks([...links, { label: '', url: 'https://' }])}>Add link</Button>}>
        <div className="col gap12">
          {links.map((l, i) => (
            <div key={i} className="row wrap" style={{ alignItems: 'flex-end' }}>
              <TextInput label={i === 0 ? 'Label' : undefined} value={l.label} disabled={ro} placeholder="Instagram" onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} style={{ width: 180 }} />
              <div className="grow" style={{ minWidth: 220 }}><TextInput label={i === 0 ? 'URL' : undefined} value={l.url} disabled={ro} onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} /></div>
              {!ro && <IconButton icon="trash" label={`Remove ${l.label}`} className="lg" onClick={() => setLinks(links.filter((_, j) => j !== i))} />}
            </div>
          ))}
          {!links.length && <span className="muted">No links yet — add your website, Instagram, Facebook, YouTube, LinkedIn or Google Business page.</span>}
        </div>
      </Card>
    </div>
  );
}

const TEMPLATES: [string, string, string][] = [
  ['shareProject', 'Share project details', '{name}, {project}, {company}, {rera}'],
  ['paymentReminder', 'Payment reminder', '{name}, {amount}, {unit}, {date}, {company}'],
  ['greeting', 'Greeting / thank-you', '{name}, {company}'],
];
export function TemplatesSection() {
  const { data } = useSettings(); const { save, busy } = useSaveSection();
  const [t, setT] = useState<Record<string, string>>({ ...data.settings.messageTemplates });
  const ro = !data.canEdit;
  const sample = (s: string) => s.replace(/\{name\}/g, 'Ankit Jain').replace(/\{project\}/g, 'Skyline Residency').replace(/\{company\}/g, data.company.name)
    .replace(/\{rera\}/g, 'P51800045678').replace(/\{amount\}/g, '₹ 18,40,000').replace(/\{unit\}/g, 'B-1204').replace(/\{date\}/g, '15-Dec-2026');
  return (
    <div className="col gap16">
      <SectionTitle title="Message templates" lede="Pre-filled text when users share from WhatsApp, SMS or email" actions={!ro && <Button variant="primary" icon="save" loading={busy} onClick={() => save('templates', { messageTemplates: t })}>Save changes</Button>} />
      <ReadOnlyNote />
      {TEMPLATES.map(([k, title, ph]) => (
        <Card key={k} title={title} sub={`Placeholders: ${ph}`}>
          <div className="grid g2">
            <TextArea label="Template" value={t[k] || ''} disabled={ro} onChange={(e) => setT({ ...t, [k]: e.target.value })} />
            <div className="field">Preview<div className="banner gray" style={{ whiteSpace: 'pre-wrap', minHeight: 84 }}>{sample(t[k] || '') || '—'}</div></div>
          </div>
        </Card>
      ))}
    </div>
  );
}
