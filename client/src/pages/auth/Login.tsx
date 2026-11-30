// Login → OTP for both portals (PRD §4): mobile + 6-digit OTP (email fallback), 5-minute expiry, 3 resends, lockout after 5 wrong tries.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Icon } from '../../components/Icon';
import { Logo } from '../../components/Logo';
import { Banner, Button, Segmented } from '../../components/ui';
import { post } from '../../lib/api';
import { useAuth, type User } from '../../lib/auth';

type Portal = 'platform' | 'company';
const DEMO: Record<Portal, { label: string; who: string; mobile: string }[]> = {
  company: [
    { label: 'Admin', who: 'Arjun Kapoor', mobile: '98200 11223' },
    { label: 'Director', who: 'Meera Kapoor', mobile: '98200 11224' },
    { label: 'Manager', who: 'Rahul Mehta', mobile: '98200 11225' },
    { label: 'Team Leader', who: 'Priya Sharma', mobile: '98200 11226' },
    { label: 'Sales Executive', who: 'Amit Verma', mobile: '98200 11227' },
    { label: 'Reception / HR', who: 'Pooja Nair', mobile: '98200 11228' },
  ],
  platform: [
    { label: 'Super Admin', who: 'Vivek Malhotra', mobile: '98111 22334' },
    { label: 'Support', who: 'Anjali Rao', mobile: '98111 22335' },
    { label: 'CTO', who: 'Rakesh Iyer', mobile: '98111 22336' },
    { label: 'Finance', who: 'Neha Bhatia', mobile: '98111 22337' },
  ],
};

export default function Login({ portal }: { portal: Portal }) {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const { setSession, notice, clearNotice } = useAuth();
  const [channel, setChannel] = useState<'mobile' | 'email'>('mobile');
  const [identifier, setIdentifier] = useState('');
  const [step, setStep] = useState<'id' | 'otp'>('id');
  const [sent, setSent] = useState<{ sentTo: string; resendsLeft: number; devOtp?: string; expiresIn: number } | null>(null);
  const [digits, setDigits] = useState(['', '', '', '', '', '']);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [cool, setCool] = useState(0);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const isSA = portal === 'platform';

  useEffect(() => { if (cool <= 0) return; const t = setTimeout(() => setCool((c) => c - 1), 1000); return () => clearTimeout(t); }, [cool]);

  async function sendOtp(e?: React.FormEvent) {
    e?.preventDefault(); setErr(null); clearNotice();
    if (!identifier.trim()) { setErr(channel === 'mobile' ? 'Enter your mobile number' : 'Enter your email'); return; }
    if (channel === 'mobile' && identifier.replace(/\D/g, '').length < 10) { setErr('Enter a 10-digit mobile number'); return; }
    setBusy(true);
    try {
      const r = await post('/auth/otp/request', { portal, channel, identifier });
      setSent(r); setStep('otp'); setDigits(['', '', '', '', '', '']); setCool(30);
      setTimeout(() => boxes.current[0]?.focus(), 50);
    } catch (e: any) {
      setErr(e.status === 404
        ? `${e.message}. ${isSA ? 'Company users log in on the company login page.' : 'Real eState Guru team members (Super Admin) log in on the Super Admin login page.'}`
        : e.message);
    } finally { setBusy(false); }
  }

  async function verify(code = digits.join('')) {
    if (code.length !== 6) { setErr('Enter the 6-digit OTP'); return; }
    setBusy(true); setErr(null);
    try {
      const r = await post<{ token: string; user: User }>('/auth/otp/verify', { portal, channel, identifier, code });
      setSession(r.token, r.user);
      const next = params.get('next');
      if (r.user.type === 'platform') nav(next?.startsWith('/sa') ? next : '/sa/dashboard', { replace: true });
      else nav(r.user.renewOnly ? '/subscription' : next && !next.startsWith('/sa') ? next : '/dashboard', { replace: true });
    } catch (e: any) { setErr(e.message); setDigits(['', '', '', '', '', '']); boxes.current[0]?.focus(); }
    finally { setBusy(false); }
  }

  function setDigit(i: number, v: string) {
    const clean = v.replace(/\D/g, '');
    if (clean.length > 1) { // paste
      const arr = clean.slice(0, 6).split(''); const next = ['', '', '', '', '', ''].map((_, k) => arr[k] || '');
      setDigits(next); if (arr.length === 6) verify(next.join('')); else boxes.current[arr.length]?.focus(); return;
    }
    const next = [...digits]; next[i] = clean; setDigits(next);
    if (clean && i < 5) boxes.current[i + 1]?.focus();
    if (clean && i === 5 && next.every(Boolean)) verify(next.join(''));
  }

  return (
    <div className="auth">
      <div className="auth-left">
        <Logo size={44} />
        <div className="col" style={{ gap: 18 }}>
          <span className="badge-soft glass"><span className="ring" />{isSA ? 'Super Admin' : 'Real estate CRM'}</span>
          {isSA
            ? <div className="pitch">Run every customer, plan and <span className="accent">payment</span> from one console.</div>
            : <div className="pitch">Every lead followed up. Every <span className="accent">rupee</span> tracked.</div>}
          <div className="lede">{isSA ? 'Platform console for the Real eState Guru team.' : 'The CRM for real estate companies and broker partners — leads, site visits, clients, payments and your sales team, on web and mobile.'}</div>
          <div className="ticks">
            {['Data hosted in India', 'OTP-secured login', 'English · हिंदी'].map((x) => <span key={x} className="row" style={{ gap: 8 }}><Icon name="checkCircle" size={16} />{x}</span>)}
          </div>
        </div>
        <div className="copy" style={{ color: '#DDE3FF', fontSize: 13 }}>© 2026 Real eState Guru · {isSA ? <Link to="/login" style={{ color: '#fff' }}>Company login</Link> : <Link to="/sa/login" style={{ color: '#fff' }}>Super Admin login</Link>}</div>
      </div>

      <div className="auth-right">
        <div className="auth-card">
          {step === 'id' ? (
            <form onSubmit={sendOtp} className="col" style={{ gap: 20 }}>
              <div className="col" style={{ gap: 8, alignItems: 'flex-start' }}>
                <span className="badge-soft"><span className="ring" />Welcome back</span>
                <h1 style={{ marginTop: 6 }}>{isSA ? <>Super Admin <span className="accent">login</span></> : <>Log in to your <span className="accent">company</span></>}</h1>
                <p style={{ margin: 0 }} className="slate">We will send a 6-digit OTP to verify it is you.</p>
              </div>
              {notice && <Banner tone="warn">{notice}</Banner>}
              <Segmented value={channel} onChange={(v) => { setChannel(v); setIdentifier(''); setErr(null); }} options={[{ value: 'mobile', label: 'Mobile number' }, { value: 'email', label: 'Email' }]} label="Login with" />
              {channel === 'mobile' ? (
                <label className="field">Mobile number
                  <div className="row">
                    <span className="input lg" style={{ width: 84, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--soft)' }}>+91</span>
                    <input className="input lg" type="tel" inputMode="numeric" autoComplete="tel-national" value={identifier} placeholder="98200 11223" onChange={(e) => setIdentifier(e.target.value)} aria-invalid={!!err} autoFocus />
                  </div>
                </label>
              ) : (
                <label className="field">Email
                  <input className="input lg" type="email" autoComplete="email" value={identifier} placeholder="you@company.in" onChange={(e) => setIdentifier(e.target.value)} aria-invalid={!!err} autoFocus />
                </label>
              )}
              {err && <Banner tone="danger">{err}</Banner>}
              <Button type="submit" variant="primary" block loading={busy} icon="send">Send OTP</Button>
              <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5 }} className="muted">By continuing you agree to the <a href="#terms">Terms of Service</a> and <a href="#privacy">Privacy Policy</a>. OTP is valid for 5 minutes.</p>
              <div className="demo-accounts">
                <div className="row between mb8"><b style={{ fontSize: 12 }}>Demo accounts</b><span className="muted">tap to fill</span></div>
                <div className="grid g2" style={{ gap: 6 }}>
                  {DEMO[portal].map((d) => (
                    <button key={d.mobile} type="button" onClick={() => { setChannel('mobile'); setIdentifier(d.mobile); setErr(null); }}>
                      <b>{d.label}</b><span>{d.who} · {d.mobile}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="portal-switch">
                {isSA
                  ? <>Company user? <Link to="/login">Go to company login →</Link></>
                  : <>Real eState Guru team? <Link to="/sa/login">Go to Super Admin login →</Link></>}
              </div>
            </form>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); verify(); }} className="col" style={{ gap: 20 }}>
              <button type="button" className="btn btn-ghost" style={{ alignSelf: 'flex-start', paddingLeft: 0 }} onClick={() => { setStep('id'); setErr(null); }}>
                <Icon name="chevronLeft" size={16} />Change {channel === 'mobile' ? 'number' : 'email'}
              </button>
              <div className="col" style={{ gap: 6 }}>
                <h1>Enter <span className="accent">OTP</span></h1>
                <p style={{ margin: 0 }} className="slate">Sent to {sent?.sentTo} by {channel === 'mobile' ? 'SMS' : 'email'}</p>
              </div>
              <div className="otp-boxes" role="group" aria-label="One-time password">
                {digits.map((d, i) => (
                  <input key={i} ref={(el) => { boxes.current[i] = el; }} className={d ? 'filled' : ''} aria-label={`OTP digit ${i + 1}`} inputMode="numeric" autoComplete={i === 0 ? 'one-time-code' : 'off'}
                    maxLength={i === 0 ? 6 : 1} value={d} onChange={(e) => setDigit(i, e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Backspace' && !digits[i] && i > 0) boxes.current[i - 1]?.focus(); }} />
                ))}
              </div>
              {sent?.devOtp && (
                <div className="banner violet" style={{ alignItems: 'center' }}>
                  <Icon name="info" size={17} /><span className="grow">Local demo — no SMS gateway is connected. Your OTP is <b style={{ letterSpacing: 2 }}>{sent.devOtp}</b></span>
                  <button type="button" className="btn btn-sm btn-secondary" onClick={() => { const a = sent.devOtp!.split(''); setDigits(a); verify(sent.devOtp); }}>Use it</button>
                </div>
              )}
              <div className="row between small slate">
                {cool > 0 ? <span>Resend OTP in 00:{String(cool).padStart(2, '0')}</span>
                  : sent && sent.resendsLeft > 0 ? <button type="button" className="btn btn-ghost btn-sm" style={{ paddingLeft: 0 }} onClick={() => sendOtp()}>Resend OTP ({sent.resendsLeft} left)</button>
                  : <span>No resends left</span>}
                {channel === 'mobile' && <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setChannel('email'); setIdentifier(''); setStep('id'); }}>Get OTP on email</button>}
              </div>
              {err && <Banner tone="danger">{err}</Banner>}
              <Button type="submit" variant="primary" block loading={busy} icon="arrowRight">Verify &amp; log in</Button>
              <div className="banner gray"><Icon name="lock" size={17} /><div>5 wrong attempts lock login for 30 minutes.</div></div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
