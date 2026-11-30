// Super Admin profile (PRD §5.9): details, photo, OTP-verified email/mobile change, active sessions.
import { useEffect, useState } from 'react';
import { Page } from '../../layouts/Shell';
import { Avatar, Banner, Button, Card, ErrorState, FileDrop, Loading, Modal, PageHeader, Pill, TextInput, ToggleRow, useToast } from '../../components/ui';
import { get, post, put } from '../../lib/api';
import { useFetch } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { dateTime } from '../../lib/format';

export default function SaProfile() {
  const toast = useToast(); const { refresh, logout } = useAuth();
  const { data, error, reload } = useFetch<any>('/sa/profile');
  const sessions = useFetch<any[]>('/auth/sessions');
  const [f, setF] = useState({ name: '', designation: '', address: '' });
  const [busy, setBusy] = useState(false); const [photo, setPhoto] = useState(false);
  const [contact, setContact] = useState<'email' | 'mobile' | null>(null);
  const [alerts, setAlerts] = useState(() => { try { return localStorage.getItem('reg_login_alerts') !== '0'; } catch { return true; } });
  useEffect(() => { if (data) setF({ name: data.name || '', designation: data.designation || '', address: data.address || '' }); }, [data]);

  async function save() {
    if (!f.name.trim()) { toast.error('Enter your name'); return; }
    setBusy(true);
    try { await put('/sa/profile', f); toast.success('Profile saved'); reload(); refresh(); } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  }
  async function setPhotoUrl(url: string | null) {
    try { await put('/sa/profile', { photo: url }); toast.success(url ? 'Photo updated' : 'Photo removed'); setPhoto(false); reload(); refresh(); } catch (e: any) { toast.error(e.message); }
  }
  async function logoutOthers() { try { await post('/auth/sessions/logout-others'); toast.success('Other devices logged out'); sessions.reload(); } catch (e: any) { toast.error(e.message); } }

  if (error) return <Page><ErrorState message={error} onRetry={reload} /></Page>;
  if (!data) return <Page><Loading /></Page>;
  return (
    <Page>
      <PageHeader title="My profile" crumbs={[{ label: 'Super Admin' }, { label: 'Profile' }]} />
      <div className="grid g12">
        <div className="col gap16">
          <Card>
            <div className="col gap16">
              <div className="row gap16 wrap">
                <Avatar name={data.name} src={data.photo} size={72} />
                <div className="col gap4"><b style={{ fontFamily: 'var(--font-display)', fontSize: 20 }}>{data.name}</b>
                  <Pill color="purple" dot={false}>{data.role}</Pill><span className="small slate">{data.emp_code} · {data.designation}</span></div>
              </div>
              <Button size="sm" icon="camera" onClick={() => setPhoto(true)}>Change photo</Button>
            </div>
          </Card>
          <Card title="Security">
            <div className="col gap16">
              <ToggleRow title="Login alerts by email" checked={alerts} onChange={(v) => { setAlerts(v); try { localStorage.setItem('reg_login_alerts', v ? '1' : '0'); } catch { /* ignore */ } toast.success(v ? 'Login alerts on' : 'Login alerts off'); }} />
              <div>
                <div className="row between wrap"><div><div className="strong">Active sessions</div><div className="small muted">{sessions.data ? `${sessions.data.length} device${sessions.data.length === 1 ? '' : 's'}` : '…'}</div></div>
                  <Button size="sm" onClick={logoutOthers} disabled={(sessions.data?.length || 0) <= 1}>Log out other devices</Button></div>
                <div className="col gap4 mt8">{(sessions.data || []).map((s) => (
                  <div key={s.id} className="small slate row between"><span>{deviceName(s.user_agent)}{s.current && <Pill color="green">This device</Pill>}</span><span className="muted">{dateTime(new Date(s.last_seen).toISOString().slice(0, 10))}</span></div>
                ))}</div>
              </div>
              <div className="row between wrap"><div><div className="strong">Log out</div><div className="small muted">End this session</div></div>
                <Button size="sm" variant="danger-outline" icon="logout" onClick={async () => { await logout(); window.location.href = '/sa/login'; }}>Log out</Button></div>
            </div>
          </Card>
        </div>
        <Card title="Personal details" actions={<Button variant="primary" size="sm" loading={busy} onClick={save}>Save</Button>}>
          <div className="form-grid two">
            <TextInput label="Full name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            <TextInput label="Employee ID" value={data.emp_code || ''} disabled />
            <div className="field"><label>Email</label><div className="row"><input className="input" value={data.email || ''} disabled /><Button size="sm" onClick={() => setContact('email')}>Change</Button></div><span className="hint">Change needs OTP verification</span></div>
            <div className="field"><label>Mobile</label><div className="row"><input className="input" value={data.mobile || ''} disabled /><Button size="sm" onClick={() => setContact('mobile')}>Change</Button></div><span className="hint">Change needs OTP verification</span></div>
            <TextInput label="Designation" value={f.designation} onChange={(e) => setF({ ...f, designation: e.target.value })} />
            <TextInput label="Role" value={data.role} disabled hint="Changed by a Super Admin in Platform users" />
            <TextInput label="Address" span="all" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
          </div>
        </Card>
      </div>
      <Modal open={photo} onClose={() => setPhoto(false)} title="Change photo" size="sm" footer={<>{data.photo && <Button variant="danger-outline" onClick={() => setPhotoUrl(null)}>Remove photo</Button>}<Button onClick={() => setPhoto(false)}>Close</Button></>}>
        <FileDrop label="Profile photo" hint="PNG or JPG, up to 10 MB" accept="image/*" onUploaded={(url) => url && setPhotoUrl(url)} />
      </Modal>
      <ContactChange field={contact} onClose={() => setContact(null)} onDone={() => { reload(); refresh(); }} />
    </Page>
  );
}

function ContactChange({ field, onClose, onDone }: { field: 'email' | 'mobile' | null; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [value, setValue] = useState(''); const [step, setStep] = useState<'value' | 'otp'>('value'); const [code, setCode] = useState('');
  const [dev, setDev] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { if (field) { setValue(''); setStep('value'); setCode(''); setErr(null); setDev(null); } }, [field]);
  async function send() {
    setBusy(true); setErr(null);
    try { const r = await post('/sa/profile/contact/otp', { field, value }); setDev(r.devOtp || null); setStep('otp'); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  async function verify() {
    setBusy(true); setErr(null);
    try { await post('/sa/profile/contact/verify', { code }); toast.success(`${field === 'email' ? 'Email' : 'Mobile'} updated`); onDone(); onClose(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Modal open={!!field} onClose={onClose} size="sm" title={`Change ${field}`}
      footer={<><Button onClick={onClose}>Cancel</Button>{step === 'value' ? <Button variant="primary" icon="send" loading={busy} onClick={send}>Send OTP</Button> : <Button variant="primary" loading={busy} onClick={verify}>Verify &amp; save</Button>}</>}>
      {step === 'value' ? <TextInput label={field === 'email' ? 'New email' : 'New mobile number'} type={field === 'email' ? 'email' : 'tel'} value={value} onChange={(e) => setValue(e.target.value)} error={err} autoFocus />
        : <>
          <div className="slate">Enter the 6-digit OTP sent to {value}.</div>
          {dev && <Banner tone="violet">Local demo — no SMS/email gateway is connected. Your OTP is <b>{dev}</b></Banner>}
          <TextInput label="OTP" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} error={err} autoFocus />
        </>}
    </Modal>
  );
}

function deviceName(ua = '') {
  const b = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : /curl/.test(ua) ? 'API client' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  return `${b}${os ? ` on ${os}` : ''} `;
}
void get;
