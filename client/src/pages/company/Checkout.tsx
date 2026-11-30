// Checkout (PRD §6.13): billing details, payment method (simulated Razorpay test mode), autopay mandate, order summary.
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Page } from '../../layouts/Shell';
import { Banner, Button, Card, Checkbox, ErrorState, Loading, PageHeader, SelectInput, TextInput, useToast } from '../../components/ui';
import { Icon } from '../../components/Icon';
import { get, post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { date, inr, num } from '../../lib/format';
import { openInvoice } from './billing/invoice';

type Quote = {
  plan: { id: number; name: string; lead_limit: number; employee_limit: number; director_limit: number }; current: { id: number; name: string } | null; kind: 'renew' | 'upgrade' | 'new'; months: number;
  list: number; discountPct: number; discount: number; discountTo: string | null; coupon: string | null; couponPct: number; couponOff: number; credit: number; creditNote: string | null;
  subtotal: number; gstPct: number; tax: number; total: number; start: string; expiry: string;
};
type Method = 'UPI' | 'Card' | 'Net banking' | 'Wallet';
const DUR: Record<number, string> = { 1: '1 month', 3: '3 months', 6: '6 months', 12: '1 year', 24: '2 years' };
const BANKS = ['HDFC Bank', 'ICICI Bank', 'State Bank of India', 'Axis Bank', 'Kotak Mahindra Bank', 'Yes Bank'];
const WALLETS = ['Paytm', 'PhonePe', 'Amazon Pay', 'Mobikwik'];

export default function Checkout() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const { user, refresh } = useAuth();
  const planId = Number(params.get('plan')); const months = Number(params.get('months'));
  const [q, setQ] = useState<Quote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [coupon, setCoupon] = useState(''); const [couponErr, setCouponErr] = useState<string | null>(null);
  const [billing, setBilling] = useState({ name: '', gstin: '', email: '', phone: '', address: '', city: '', pin: '' });
  const [method, setMethod] = useState<Method>('UPI');
  const [pay, setPay] = useState({ upi: '', cardNumber: '', expiry: '', cvv: '', cardName: '', bank: '', wallet: '' });
  const [autopay, setAutopay] = useState(true);
  const [agree, setAgree] = useState(true);
  const [busy, setBusy] = useState(false);
  const [payErr, setPayErr] = useState<string | null>(null);
  const [done, setDone] = useState<any>(null);

  const loadQuote = useCallback(async (c?: string) => {
    try { setQ(await post('/subscription/quote', { plan_id: planId, months, coupon: c || undefined })); setError(null); setCouponErr(null); return true; }
    catch (e: any) { if (c) { setCouponErr(e.message); return false; } setError(e.message); return false; }
  }, [planId, months]);
  useEffect(() => { loadQuote(); }, [loadQuote]);
  useEffect(() => {
    get('/subscription').then((d) => setBilling((b) => ({ ...b, name: d.company.name || '', gstin: d.company.gstin || '', email: d.company.email || '', phone: d.company.mobile || '', address: d.company.address || '', city: d.company.city || '' }))).catch(() => {});
  }, []);

  async function submit(simulateFail = false) {
    setPayErr(null);
    if (!agree) { setPayErr('Accept the Terms of Service to continue'); return; }
    setBusy(true);
    try {
      const r = await post('/subscription/checkout', { plan_id: planId, months, coupon: q?.coupon || undefined, method, payment: pay, autopay: autopay && ['UPI', 'Card'].includes(method), billing, simulateFail });
      setDone(r); await refresh(); toast.success('Payment successful');
    } catch (e: any) { setPayErr(e.message); } finally { setBusy(false); }
  }

  if (!planId || !months) return <Page><ErrorState message="Pick a plan first." onRetry={() => nav('/subscription')} /></Page>;
  if (error) return <Page><PageHeader title="Checkout" crumbs={[{ label: 'Subscription', to: '/subscription' }, { label: 'Checkout' }]} /><Banner tone="danger">{error}</Banner><div><Button to="/subscription" icon="arrowLeft">Back to plans</Button></div></Page>;
  if (!q) return <Page><Loading /></Page>;

  if (done) return (
    <Page>
      <Card className="col gap16" >
        <div className="col gap12" style={{ alignItems: 'center', textAlign: 'center', padding: '24px 0' }}>
          <span className="empty"><span className="ei" style={{ background: '#DCFCE7', color: '#166534', width: 64, height: 64, borderRadius: 20 }}><Icon name="checkCircle" size={30} /></span></span>
          <h1 style={{ fontSize: 26, fontWeight: 800 }}>Payment <span className="accent">successful</span></h1>
          <div className="slate">{done.plan} plan is active till <b>{date(done.expiry)}</b>. A GST invoice has been emailed to {billing.email}.</div>
          <div className="small muted">Amount {inr(done.total)} · Invoice {done.invoiceNo} · Transaction {done.txn}</div>
          <div className="row wrap" style={{ justifyContent: 'center' }}>
            <Button icon="download" onClick={() => openInvoice(done.paymentId).catch((e) => toast.error(e.message))}>Download invoice</Button>
            <Button variant="primary" onClick={() => nav(user?.renewOnly ? '/subscription' : '/dashboard')}>Go to dashboard</Button>
            <Button variant="ghost" to="/subscription">Back to subscription</Button>
          </div>
        </div>
      </Card>
    </Page>
  );

  const title = q.kind === 'upgrade' ? `Upgrade from ${q.current?.name} to ${q.plan.name}` : q.kind === 'renew' ? `Renew ${q.plan.name}` : `Subscribe to ${q.plan.name}`;
  const setB = (k: keyof typeof billing) => (e: React.ChangeEvent<HTMLInputElement>) => setBilling({ ...billing, [k]: e.target.value });
  const setP = (k: keyof typeof pay) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setPay({ ...pay, [k]: e.target.value });
  const free = q.total === 0;
  return (
    <Page>
      <PageHeader title="Checkout" lede={title} crumbs={[{ label: 'Subscription', to: '/subscription' }, { label: 'Checkout' }]} actions={<Button to="/subscription" icon="arrowLeft">Back to plans</Button>} />
      <div className="grid g21" style={{ alignItems: 'start' }}>
        <div className="col gap16">
          <Card title="Billing details" sub="Printed on your GST invoice">
            <div className="form-grid two">
              <TextInput label="Company name" required value={billing.name} onChange={setB('name')} />
              <TextInput label="GSTIN" value={billing.gstin} onChange={setB('gstin')} placeholder="27AABCS1234F1Z5" hint="Add it to claim input tax credit" />
              <TextInput label="Billing email" required type="email" value={billing.email} onChange={setB('email')} />
              <TextInput label="Phone" value={billing.phone} onChange={setB('phone')} />
              <TextInput label="Address" value={billing.address} onChange={setB('address')} span={2} />
              <TextInput label="City" value={billing.city} onChange={setB('city')} />
              <TextInput label="PIN code" inputMode="numeric" maxLength={6} value={billing.pin} onChange={setB('pin')} />
            </div>
          </Card>
          {!free && (
            <Card title="Payment method" actions={<span className="pill amber"><span className="dot" />Test mode — no real money is charged</span>}>
              <div className="col gap16">
                <div className="seg" role="group" aria-label="Payment method">
                  {(['UPI', 'Card', 'Net banking', 'Wallet'] as Method[]).map((m) => (
                    <button key={m} type="button" aria-pressed={method === m} onClick={() => { setMethod(m); setPayErr(null); }}>{m === 'Card' ? 'Cards' : m === 'Wallet' ? 'Wallets' : m === 'Net banking' ? 'Net Banking' : m}</button>
                  ))}
                </div>
                {method === 'UPI' && <TextInput label="UPI ID" required value={pay.upi} onChange={setP('upi')} placeholder="sunriserealty@okhdfcbank" hint="You will approve the payment in your UPI app. Test: any valid-looking ID works." />}
                {method === 'Card' && (
                  <div className="form-grid two">
                    <TextInput label="Card number" required inputMode="numeric" value={pay.cardNumber} placeholder="4111 1111 1111 1111" maxLength={19}
                      onChange={(e) => setPay({ ...pay, cardNumber: e.target.value.replace(/\D/g, '').slice(0, 16).replace(/(\d{4})(?=\d)/g, '$1 ') })} span={2} hint="Test card: 4111 1111 1111 1111" />
                    <TextInput label="Name on card" required value={pay.cardName} onChange={setP('cardName')} span={2} />
                    <TextInput label="Expiry (MM/YY)" required value={pay.expiry} placeholder="12/28" maxLength={5}
                      onChange={(e) => { const d = e.target.value.replace(/\D/g, '').slice(0, 4); setPay({ ...pay, expiry: d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d }); }} />
                    <TextInput label="CVV" required type="password" inputMode="numeric" maxLength={4} value={pay.cvv} onChange={(e) => setPay({ ...pay, cvv: e.target.value.replace(/\D/g, '') })} />
                  </div>
                )}
                {method === 'Net banking' && <SelectInput label="Bank" required placeholder="Choose your bank" value={pay.bank} onChange={setP('bank')} options={BANKS} />}
                {method === 'Wallet' && <SelectInput label="Wallet" required placeholder="Choose a wallet" value={pay.wallet} onChange={setP('wallet')} options={WALLETS} />}
                {['UPI', 'Card'].includes(method) ? (
                  <div className="toggle-row" style={{ background: 'var(--soft)', borderRadius: 12, padding: '12px 14px' }}>
                    <div><div className="t">Turn on autopay</div><div className="d">{method === 'UPI' ? 'UPI AutoPay mandate' : 'Card mandate'} · pre-debit notice 24 h before renewal · cancel any time</div></div>
                    <button type="button" className="toggle" aria-pressed={autopay} aria-label="Autopay" onClick={() => setAutopay(!autopay)}><span /></button>
                  </div>
                ) : <div className="small muted">Autopay is available with UPI and cards.</div>}
              </div>
            </Card>
          )}
        </div>

        <Card title="Order summary" className="col gap12">
          <div className="col gap12">
            <div>
              <div className="strong">{q.plan.name} plan · {DUR[q.months] || `${q.months} months`}</div>
              <div className="small muted">{num(q.plan.lead_limit)} leads · {num(q.plan.employee_limit)} employees · {num(q.plan.director_limit)} directors</div>
            </div>
            <Row label="Plan price" value={inr(q.list)} />
            {q.discount > 0 && <Row label={`Discount ${q.discountPct}% off${q.discountTo ? ` till ${date(q.discountTo)}` : ''}`} value={`− ${inr(q.discount)}`} tone="ok" />}
            {q.couponOff > 0 && <Row label={`Coupon ${q.coupon} (${q.couponPct}%)`} value={`− ${inr(q.couponOff)}`} tone="ok" />}
            {q.credit > 0 && <Row label={<>Credit from {q.current?.name}<div className="small muted">{q.creditNote}</div></>} value={`− ${inr(q.credit)}`} tone="ok" />}
            <hr style={{ border: 'none', borderTop: '1px solid var(--border)', margin: 0, width: '100%' }} />
            <Row label="Sub-total" value={inr(q.subtotal)} />
            <Row label={`GST ${q.gstPct}%`} value={inr(q.tax)} />
            <div className="row between" style={{ fontFamily: 'var(--font-display)', fontSize: 20, fontWeight: 800 }}><span>Total</span><span className="num">{inr(q.total)}</span></div>
            <div className="small slate">{q.kind === 'renew' ? <>New expiry <b>{date(q.expiry)}</b> (added to your current validity)</> : <>Valid {date(q.start)} → <b>{date(q.expiry)}</b></>}</div>
            {q.discountPct === 0 && (
              <div className="col gap4">
                <div className="row" style={{ alignItems: 'flex-end' }}>
                  <TextInput label="Coupon code" value={coupon} onChange={(e) => setCoupon(e.target.value.toUpperCase())} error={couponErr} placeholder="LAUNCH30" />
                  {q.coupon ? <Button onClick={() => { setCoupon(''); loadQuote(); }}>Remove</Button> : <Button disabled={!coupon.trim()} onClick={() => loadQuote(coupon)}>Apply</Button>}
                </div>
              </div>
            )}
            {payErr && <Banner tone="danger">{payErr}</Banner>}
            <Checkbox label={<span className="small">I agree to the <a href="#terms">Terms of Service</a> and <a href="#privacy">Privacy Policy</a></span>} checked={agree} onChange={setAgree} />
            <Button variant="primary" block icon="lock" loading={busy} onClick={() => submit(false)}>{free ? 'Activate plan' : `Pay ${inr(q.total)}`}</Button>
            {!free && <Button variant="ghost" size="sm" disabled={busy} onClick={() => submit(true)}>Simulate a failed payment (test)</Button>}
            <div className="small muted center">A GST invoice is emailed after payment. Secured by Razorpay.</div>
          </div>
        </Card>
      </div>
    </Page>
  );
}

function Row({ label, value, tone }: { label: React.ReactNode; value: string; tone?: 'ok' }) {
  return <div className="row between top"><span className="slate">{label}</span><span className="num strong" style={tone === 'ok' ? { color: 'var(--success)' } : undefined}>{value}</span></div>;
}
