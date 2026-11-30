// My profile (PRD §6.13): photo, personal details, language, mobile/email change via OTP, devices, log out.
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Page } from '../../layouts/Shell';
import { Avatar, Banner, Button, Card, ErrorState, KV, Loading, Modal, PageHeader, Pill, Segmented, TextInput, useToast } from '../../components/ui';
import { Icon } from '../../components/Icon';
import { get, post, put, uploadFile } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useFetch } from '../../lib/hooks';
import { useI18n } from '../../lib/i18n';
import { ago, date } from '../../lib/format';

export default function Profile() {
  const { user, refresh, logout } = useAuth();
  const { setLang } = useI18n();
  const nav = useNavigate();
  const toast = useToast();
  const { data, loading, error, reload } = useFetch<any>('/profile');
  const sessions = useFetch<any[]>('/auth/sessions');
  const [f, setF] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [change, setChange] = useState<null | 'mobile' | 'email'>(null);
  const [confirmOut, setConfirmOut] = useState(false);
  const [co, setCo] = useState<any>(null);
  useEffect(() => {
    if (!data) return;
    const u = data.user;
    setF({ name: u.name || '', address: u.address || '', whatsapp: u.whatsapp || '', emergency_name: u.emergency_name || '', emergency_relation: u.emergency_relation || '', emergency_mobile: u.emergency_mobile || '', language: u.language || 'en' });
    setCo({ logo: data.company.logo || '', poc_name: data.company.poc_name || '', poc_mobile: data.company.poc_mobile || '', poc_email: data.company.poc_email || '' });
  }, [data]);
  if (loading && !data) return <Page><Loading /></Page>;
  if (error) return <Page><ErrorState message={error} onRetry={reload} /></Page>;
  if (!f) return <Page><Loading /></Page>;
  const u = data.user;
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function save() {
    if (f.name.trim().length < 2) { toast.error('Enter your full name'); return; }
    setBusy(true);
    try { await put('/profile', f); setLang(f.language); await refresh(); reload(); toast.success('Profile saved'); }
    catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  }
  async function changePhoto(file?: File) {
    if (!file) return;
    try { const r = await uploadFile(file); await put('/profile', { photo: r.url }); await refresh(); reload(); toast.success('Photo updated'); }
    catch (e: any) { toast.error(e.message); }
  }
  async function saveCompany() {
    try { await put('/settings/company', co); await refresh(); reload(); toast.success('Company profile saved'); } catch (e: any) { toast.error(e.message); }
  }
  async function companyLogo(file?: File) {
    if (!file) return;
    try { const r = await uploadFile(file); setCo({ ...co, logo: r.url }); await put('/settings/company', { logo: r.url }); await refresh(); toast.success('Company logo updated'); } catch (e: any) { toast.error(e.message); }
  }
  const imp = data.impersonating;
  return (
    <Page>
      <PageHeader title="My profile" crumbs={[{ label: user?.company?.name || 'Company' }, { label: 'Profile' }]} />
      {imp && <Banner tone="warn" icon="eye">You are viewing as {u.name}. Login details can't be changed while impersonating.</Banner>}
      <div className="grid g12" style={{ alignItems: 'start' }}>
        <div className="col gap16">
          <Card>
            <div className="col gap16">
              <div className="row gap16 wrap">
                <Avatar name={u.name} src={u.photo} size={72} />
                <div className="col gap4">
                  <div style={{ fontFamily: 'var(--font-display)', fontSize: 20, fontWeight: 800 }}>{u.name}</div>
                  <span style={{ alignSelf: 'flex-start' }}><Pill color="violet" dot={false}>{u.role_name}</Pill></span>
                  <div className="small slate">{u.emp_code} · {user?.company?.name}</div>
                </div>
              </div>
              <label className="btn btn-secondary btn-sm" style={{ alignSelf: 'flex-start' }}>
                <Icon name="camera" size={16} />Change photo
                <input type="file" accept="image/*" hidden onChange={(e) => { changePhoto(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
              <KV items={[['Role', u.role_name], ['Employee ID', u.emp_code], ['Reports to', u.manager_name || '—'], ['Joined', date(u.joining_date)]]} />
            </div>
          </Card>

          {data.canEditCompany && co && (
            <Card title="Company profile">
              <div className="col gap12">
                <div className="row gap12">
                  <Avatar name={data.company.name} src={co.logo || null} size={48} />
                  <label className="btn btn-secondary btn-sm"><Icon name="upload" size={16} />Change company logo<input type="file" accept="image/*" hidden onChange={(e) => { companyLogo(e.target.files?.[0]); e.target.value = ''; }} /></label>
                </div>
                <TextInput label="POC name" value={co.poc_name} onChange={(e) => setCo({ ...co, poc_name: e.target.value })} />
                <TextInput label="POC mobile" value={co.poc_mobile} onChange={(e) => setCo({ ...co, poc_mobile: e.target.value })} />
                <TextInput label="POC email" type="email" value={co.poc_email} onChange={(e) => setCo({ ...co, poc_email: e.target.value })} />
                <Button size="sm" icon="save" onClick={saveCompany}>Save company details</Button>
                <div className="small muted">Legal details (PAN, GSTIN, address) are managed by Real eState Guru. <Link to="/support?raise=account">Raise a ticket</Link> to change them.</div>
              </div>
            </Card>
          )}

          <Card title="Security">
            <div className="col gap16">
              <div>
                <div className="strong">Active devices</div>
                {sessions.loading && !sessions.data ? <Loading /> : (
                  <div className="col gap4 mt8">
                    {(sessions.data || []).map((s) => (
                      <div key={s.id} className="row small">
                        <Icon name={/Mobile|Android|iPhone/i.test(s.user_agent || '') ? 'phone' : 'globe'} size={15} />
                        <span className="grow">{device(s.user_agent)}{s.current && <b> · this device</b>}</span>
                        <span className="muted">{ago(new Date(s.last_seen).toISOString())}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <Button size="sm" disabled={(sessions.data || []).length <= 1} onClick={async () => { try { await post('/auth/sessions/logout-others'); sessions.reload(); toast.success('Logged out of other devices'); } catch (e: any) { toast.error(e.message); } }}>Log out other devices</Button>
              <div className="row between">
                <div><div className="strong">Log out</div><div className="small muted">End this session</div></div>
                <Button size="sm" variant="danger-outline" icon="logout" onClick={() => setConfirmOut(true)}>Log out</Button>
              </div>
            </div>
          </Card>
        </div>

        <Card title="Personal details" actions={<Button variant="primary" size="sm" icon="save" loading={busy} onClick={save}>Save</Button>}>
          <div className="form-grid two">
            <TextInput label="Full name" required value={f.name} onChange={set('name')} />
            <TextInput label="Employee ID" value={u.emp_code || ''} disabled />
            <ContactField label="Mobile (login)" value={u.mobile} onChange={() => setChange('mobile')} disabled={imp} />
            <ContactField label="Email" value={u.email || '—'} onChange={() => setChange('email')} disabled={imp} />
            <TextInput label="WhatsApp number" value={f.whatsapp} onChange={set('whatsapp')} />
            <TextInput label="Address" value={f.address} onChange={set('address')} />
            <div className="form-section">Emergency contact</div>
            <TextInput label="Name" value={f.emergency_name} onChange={set('emergency_name')} />
            <TextInput label="Relation" value={f.emergency_relation} onChange={set('emergency_relation')} />
            <TextInput label="Mobile" value={f.emergency_mobile} onChange={set('emergency_mobile')} />
            <div className="field">Language
              <Segmented value={f.language} onChange={(v) => setF({ ...f, language: v })} options={[{ value: 'en', label: 'English' }, { value: 'hi', label: 'हिंदी' }]} label="Language" />
            </div>
          </div>
        </Card>
      </div>
      <ChangeContact field={change} onClose={() => setChange(null)} onDone={() => { setChange(null); reload(); refresh(); }} />
      <Modal open={confirmOut} onClose={() => setConfirmOut(false)} title="Log out?" size="sm"
        footer={<><Button onClick={() => setConfirmOut(false)}>Stay logged in</Button><Button variant="danger" icon="logout" onClick={async () => { await logout(); nav('/login'); }}>Log out</Button></>}>
        <div className="slate">You will need a new OTP to log in again. Unsaved changes on this page will be lost.</div>
      </Modal>
    </Page>
  );
}

function ContactField({ label, value, onChange, disabled }: { label: string; value: string; onChange: () => void; disabled?: boolean }) {
  return (
    <div className="field">{label}
      <div className="row">
        <input className="input" value={value || ''} disabled aria-label={label} />
        <Button size="sm" onClick={onChange} disabled={disabled}>Change</Button>
      </div>
      <span className="hint">Change needs OTP verification</span>
    </div>
  );
}

function ChangeContact({ field, onClose, onDone }: { field: null | 'mobile' | 'email'; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [value, setValue] = useState(''); const [code, setCode] = useState('');
  const [sent, setSent] = useState<any>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { setValue(''); setCode(''); setSent(null); setErr(null); }, [field]);
  async function send() {
    setBusy(true); setErr(null);
    try { setSent(await post('/profile/contact/otp', { field, value })); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  async function verify() {
    setBusy(true); setErr(null);
    try { await post('/profile/contact/verify', { field, value, code }); toast.success(field === 'mobile' ? 'Mobile number changed — use it next time you log in' : 'Email changed'); onDone(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Modal open={!!field} onClose={onClose} title={field === 'mobile' ? 'Change mobile number' : 'Change email'} sub="We'll send a 6-digit OTP to the new one to verify it" size="sm"
      footer={<><Button onClick={onClose}>Cancel</Button>{sent ? <Button variant="primary" loading={busy} disabled={code.length !== 6} onClick={verify}>Verify & change</Button> : <Button variant="primary" icon="send" loading={busy} disabled={!value.trim()} onClick={send}>Send OTP</Button>}</>}>
      <TextInput label={field === 'mobile' ? 'New mobile number' : 'New email'} type={field === 'mobile' ? 'tel' : 'email'} value={value} disabled={!!sent} onChange={(e) => setValue(e.target.value)} placeholder={field === 'mobile' ? '98200 00000' : 'you@company.in'} />
      {sent && <>
        <TextInput label="OTP" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} hint={`Sent to ${sent.sentTo}`} autoFocus />
        {sent.devOtp && <Banner tone="violet">Local demo — no SMS/email gateway is connected. OTP: <b style={{ letterSpacing: 2 }}>{sent.devOtp}</b></Banner>}
        <Button variant="ghost" size="sm" onClick={() => { setSent(null); setCode(''); }}>Use a different {field}</Button>
      </>}
      {err && <Banner tone="danger">{err}</Banner>}
    </Modal>
  );
}

function device(ua?: string) {
  if (!ua) return 'Unknown device';
  const b = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : /curl|node|undici/i.test(ua) ? 'API client' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${b} on ${os}` : b;
}
void get;
