// Shared building blocks for Employees, Attendance, Leave, Expenses and Requests.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../../../components/Icon';
import { Banner, Button, Modal, Pill, SelectInput, TextArea, useToast } from '../../../components/ui';
import { get, post } from '../../../lib/api';
import { useDebounced } from '../../../lib/hooks';
import { useMeta, statusColor } from '../../../lib/meta';
import { inr } from '../../../lib/format';

export const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthLabel = (m: string) => { const [y, mo] = m.split('-').map(Number); return `${MONTHS_LONG[mo - 1]} ${y}`; };
export const shiftMonth = (m: string, n: number) => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return d.toISOString().slice(0, 7); };
export const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
export const dayRange = (from: string, to: string, half?: number | boolean) => {
  const f = new Date(`${from}T00:00:00`); const t = new Date(`${to}T00:00:00`);
  const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  if (from === to) return `${f.getDate()} ${M[f.getMonth()]} ${f.getFullYear()}${half ? ' · half day' : ''}`;
  const same = f.getMonth() === t.getMonth() && f.getFullYear() === t.getFullYear();
  return `${f.getDate()}${same ? '' : ` ${M[f.getMonth()]}`} – ${t.getDate()} ${M[t.getMonth()]} ${t.getFullYear()}`;
};

export type AttRow = { date: string; type: string; late: number; check_in: string | null; check_out: string | null; location?: string | null; marked_by_name?: string | null };
const CAL_TONE: Record<string, [string, string, string]> = {
  Present: ['#DCFCE7', '#166534', 'P'], Late: ['#FEF3C7', '#92400E', 'L'], Absent: ['#FEE2E2', '#991B1B', 'A'], 'On leave': ['#EDE9FE', '#5B21B6', 'LV'],
  'Half day': ['#FFEDD5', '#9A3412', '½'], 'Week off': ['#F1F5F9', '#64748B', 'WO'], Holiday: ['#E0F2FE', '#075985', 'H'],
};

/** Month calendar of attendance (Mon-first grid). */
export function MonthCalendar({ month, rows, holidays = [], weekOffs = ['Sunday'], onMonth, compact }: {
  month: string; rows: AttRow[]; holidays?: { date: string; name: string }[]; weekOffs?: string[]; onMonth?: (m: string) => void; compact?: boolean;
}) {
  const [y, mo] = month.split('-').map(Number);
  const days = new Date(y, mo, 0).getDate();
  const lead = (new Date(y, mo - 1, 1).getDay() + 6) % 7;
  const byDate = Object.fromEntries(rows.map((r) => [r.date, r]));
  const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const today = new Date(); const tStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  return (
    <div className="col gap12">
      {onMonth && (
        <div className="row between">
          <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => onMonth(shiftMonth(month, -1))}><Icon name="chevronLeft" size={16} /></button>
          <b style={{ fontFamily: 'var(--font-display)' }}>{monthLabel(month)}</b>
          <button type="button" className="icon-btn" aria-label="Next month" onClick={() => onMonth(shiftMonth(month, 1))}><Icon name="chevronRight" size={16} /></button>
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: compact ? 4 : 6 }}>
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="small muted center" style={{ fontWeight: 600 }}>{d}</div>)}
        {cells.map((d, i) => {
          if (!d) return <div key={i} />;
          const r = byDate[d]; const hol = holidays.find((h) => h.date === d);
          const wd = WD[new Date(`${d}T00:00:00`).getDay()];
          const kind = r ? (r.late && r.type === 'Present' ? 'Late' : r.type) : hol ? 'Holiday' : weekOffs.includes(wd) ? 'Week off' : null;
          const tone = kind ? CAL_TONE[kind] : null;
          const title = [d, kind || (d > tStr ? 'Upcoming' : 'Not marked'), hol?.name, r?.check_in ? `In ${r.check_in.slice(11, 16)}` : '', r?.check_out ? `Out ${r.check_out.slice(11, 16)}` : ''].filter(Boolean).join(' · ');
          return (
            <div key={d} title={title} aria-label={title}
              style={{ borderRadius: 10, padding: compact ? '6px 0' : '8px 4px', textAlign: 'center', background: tone ? tone[0] : d > tStr ? '#fff' : '#FAFAFC', color: tone ? tone[1] : 'var(--muted)', border: d === tStr ? '2px solid var(--primary)' : '1px solid var(--border)', minHeight: compact ? 34 : 50 }}>
              <div style={{ fontSize: 13, fontWeight: 700 }}>{Number(d.slice(8))}</div>
              {!compact && <div style={{ fontSize: 10, fontWeight: 700, marginTop: 2 }}>{tone ? tone[2] : d <= tStr ? '—' : ''}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AttendanceSummary({ s }: { s: Record<string, number> }) {
  const items: [string, string][] = [['Present', 'Present'], ['Late', 'Late'], ['On leave', 'Leave'], ['Half day', 'Half day'], ['Absent', 'Absent'], ['Week off', 'Week off'], ['Holiday', 'Holiday'], ['Not marked', 'Not marked']];
  return (
    <div className="row wrap" style={{ gap: 8 }}>
      {items.filter(([k]) => s[k]).map(([k, l]) => <Pill key={k} color={k === 'Not marked' ? 'gray' : statusColor(k === 'Late' ? 'Due' : k)}>{l} {s[k]}</Pill>)}
    </div>
  );
}

/** Reject / approve with remark dialog. */
export function DecisionDialog({ open, onClose, title, status, onSubmit, remarkLabel = 'Remark' }: { open: boolean; onClose: () => void; title: string; status: 'Approved' | 'Rejected'; onSubmit: (remark: string) => Promise<void>; remarkLabel?: string }) {
  const [remark, setRemark] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (open) { setRemark(''); setErr(null); } }, [open]);
  async function go() {
    if (status === 'Rejected' && !remark.trim()) { setErr('Enter a reason'); return; }
    setBusy(true); try { await onSubmit(remark.trim()); onClose(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant={status === 'Rejected' ? 'danger' : 'success'} icon={status === 'Rejected' ? 'x' : 'check'} loading={busy} onClick={go}>{status === 'Rejected' ? 'Reject' : 'Approve'}</Button></>}>
      <TextArea label={status === 'Rejected' ? 'Reason for rejecting' : `${remarkLabel} (optional)`} required={status === 'Rejected'} value={remark} onChange={(e) => setRemark(e.target.value)} error={err} />
    </Modal>
  );
}

/** Employee dropdown from company meta (optionally filtered). */
export function EmployeeSelect({ label, value, onChange, filter, placeholder = 'Select', required, error, hint, span }: {
  label: string; value: string | number | null | undefined; onChange: (v: string) => void; filter?: (e: any) => boolean; placeholder?: string; required?: boolean; error?: string | null; hint?: string; span?: 1 | 2 | 3 | 'all';
}) {
  const { meta } = useMeta();
  const opts = (meta?.employees || []).filter((e) => e.status === 'Active').filter(filter || (() => true)).map((e) => ({ value: e.id, label: `${e.name} · ${e.role}` }));
  return <SelectInput label={label} value={value ?? ''} onChange={(e) => onChange(e.target.value)} options={opts} placeholder={placeholder} required={required} error={error} hint={hint} span={span} />;
}

/** Search & pick a lead or client in scope (expenses mapping). */
export function LeadClientPicker({ value, onChange, error }: { value: { lead_id?: number | null; client_id?: number | null; label?: string } | null; onChange: (v: { lead_id?: number | null; client_id?: number | null; label: string } | null) => void; error?: string | null }) {
  const [q, setQ] = useState(''); const dq = useDebounced(q, 250);
  const [res, setRes] = useState<{ leads: any[]; clients: any[] } | null>(null); const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!open) return; get('/expenses/lookup', { q: dq }).then(setRes).catch(() => setRes(null)); }, [dq, open]);
  useEffect(() => { const fn = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); }; document.addEventListener('mousedown', fn); return () => document.removeEventListener('mousedown', fn); }, []);
  if (value?.label) {
    return (
      <div className="field"><span>Lead / client <span className="req">*</span></span>
        <div className="row"><span className="file-chip grow" style={{ justifyContent: 'space-between' }}><span><Icon name="target" size={14} /> {value.label}</span></span>
          <Button size="sm" variant="ghost" onClick={() => onChange(null)}>Change</Button></div>
      </div>
    );
  }
  return (
    <div className="field" ref={ref} style={{ position: 'relative' }}>
      <span>Lead / client <span className="req">*</span></span>
      <label className="search"><Icon name="search" size={16} /><input value={q} placeholder="Search name or mobile" aria-label="Search lead or client" onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); }} /></label>
      {error && <span className="err">{error}</span>}
      {open && res && (
        <div className="search-pop" style={{ width: '100%' }}>
          {!res.leads.length && !res.clients.length && <div className="muted" style={{ padding: 10 }}>No matches in your leads or clients</div>}
          {res.clients.length > 0 && <div className="grp">Clients</div>}
          {res.clients.map((c) => <a key={`c${c.id}`} href="#" onClick={(e) => { e.preventDefault(); onChange({ client_id: c.id, lead_id: null, label: `Client · ${c.name}${c.project ? ` · ${c.project}` : ''}` }); setOpen(false); }}><b>{c.name}</b><span className="small muted">{c.project} {c.unit_label}</span></a>)}
          {res.leads.length > 0 && <div className="grp">Leads</div>}
          {res.leads.map((l) => <a key={`l${l.id}`} href="#" onClick={(e) => { e.preventDefault(); onChange({ lead_id: l.id, client_id: null, label: `Lead · ${l.name || l.mobile}` }); setOpen(false); }}><b>{l.name || '—'}</b><span className="small muted">{l.mobile}</span></a>)}
        </div>
      )}
    </div>
  );
}

/** Selfie capture: live camera (getUserMedia) with file-input fallback. Uploads and returns URL. */
export function SelfieCapture({ open, onClose, onCaptured }: { open: boolean; onClose: () => void; onCaptured: (url: string) => void }) {
  const video = useRef<HTMLVideoElement>(null); const stream = useRef<MediaStream | null>(null); const file = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState<string | null>(null); const [shot, setShot] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => {
    if (!open) return;
    setShot(null); setErr(null);
    if (!navigator.mediaDevices?.getUserMedia) { setErr('Camera not available in this browser — upload a photo instead.'); return; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false })
      .then((s) => { stream.current = s; if (video.current) { video.current.srcObject = s; video.current.play().catch(() => {}); } })
      .catch(() => setErr('Camera permission denied — upload a photo instead.'));
    return () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  }, [open]);
  function snap() {
    const v = video.current; if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas'); const w = 480; c.width = w; c.height = Math.round((v.videoHeight / v.videoWidth) * w);
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height); setShot(c.toDataURL('image/jpeg', 0.8));
  }
  async function use() {
    if (!shot) return; setBusy(true);
    try { const r = await post('/uploads/dataurl', { dataUrl: shot }); onCaptured(r.url); onClose(); } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  }
  function pickFile(f?: File) {
    if (!f) return; const rd = new FileReader(); rd.onload = () => setShot(String(rd.result)); rd.readAsDataURL(f);
  }
  return (
    <Modal open={open} onClose={onClose} title="Take a selfie" sub="Fit your face in the frame" size="sm"
      footer={shot ? <><Button onClick={() => setShot(null)}>Retake</Button><Button variant="primary" icon="check" loading={busy} onClick={use}>Use photo</Button></>
        : <><Button onClick={() => file.current?.click()} icon="upload">Upload photo</Button>{!err && <Button variant="primary" icon="camera" onClick={snap}>Capture</Button>}</>}>
      {err && <Banner tone="warn">{err}</Banner>}
      <div style={{ borderRadius: 16, overflow: 'hidden', background: '#0F0D2E', aspectRatio: '3 / 4', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {shot ? <img src={shot} alt="Selfie preview" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          : <video ref={video} playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)', display: err ? 'none' : 'block' }} />}
        {!shot && err && <Icon name="camera" size={40} style={{ color: '#9C94D6' }} />}
      </div>
      <input ref={file} type="file" accept="image/*" capture="user" hidden onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ''; }} />
    </Modal>
  );
}

export function useEmployeesById() {
  const { meta } = useMeta();
  return useMemo(() => Object.fromEntries((meta?.employees || []).map((e) => [e.id, e])), [meta]);
}

export const money = (n: number) => inr(n);
