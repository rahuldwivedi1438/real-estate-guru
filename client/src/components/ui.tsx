// Shared UI components following the Real eState Guru design system. Pages compose these — don't restyle inline.
import {
  createContext, useCallback, useContext, useEffect, useId, useRef, useState,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { Icon, type IconName } from './Icon';
import { avatarTone, initials } from '../lib/format';
import { uploadFile } from '../lib/api';

/* ---------------- Buttons ---------------- */
type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'success' | 'danger' | 'danger-outline' | 'whatsapp';
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'sm' | 'md'; icon?: IconName; loading?: boolean; block?: boolean; to?: string };
export function Button({ variant = 'secondary', size = 'md', icon, loading, block, to, className = '', children, ...rest }: BtnProps) {
  const cls = `btn btn-${variant} ${size === 'sm' ? 'btn-sm' : ''} ${block ? 'btn-block' : ''} ${className}`;
  const inner = <>{loading ? <span className="spinner" style={{ width: 16, height: 16, borderWidth: 2 }} /> : icon ? <Icon name={icon} size={16} /> : null}{children}</>;
  if (to) return <Link to={to} className={cls}>{inner}</Link>;
  return <button type="button" className={cls} disabled={loading || rest.disabled} {...rest}>{inner}</button>;
}
export function IconButton({ icon, label, size = 16, className = '', to, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconName; label: string; size?: number; to?: string }) {
  if (to) return <Link to={to} className={`icon-btn ${className}`} aria-label={label} title={label}><Icon name={icon} size={size} /></Link>;
  return <button type="button" className={`icon-btn ${className}`} aria-label={label} title={label} {...rest}><Icon name={icon} size={size} /></button>;
}

/* ---------------- Layout ---------------- */
export function PageHeader({ title, accent, lede, crumbs, actions }: { title: ReactNode; accent?: string; lede?: ReactNode; crumbs?: { label: string; to?: string }[]; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        {crumbs && (
          <nav className="crumbs" aria-label="Breadcrumb">
            {crumbs.map((c, i) => (
              <span key={i} className="row gap4">
                {i > 0 && <span aria-hidden>/</span>}
                {c.to ? <Link to={c.to}>{c.label}</Link> : <span className="here">{c.label}</span>}
              </span>
            ))}
          </nav>
        )}
        <h1>{title}{accent && <> <span className="accent">{accent}</span></>}</h1>
        {lede && <div className="lede">{lede}</div>}
      </div>
      {actions && <div className="toolbar">{actions}</div>}
    </div>
  );
}
export function Card({ title, sub, actions, children, className = '', tight, flush, id }: { title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string; tight?: boolean; flush?: boolean; id?: string }) {
  return (
    <section className={`card ${tight ? 'tight' : ''} ${flush ? 'flush' : ''} ${className}`} id={id}>
      {(title || actions) && (
        <div className="card-head" style={flush ? { padding: '16px 20px 0' } : undefined}>
          <div>{title && <h2>{title}</h2>}{sub && <div className="sub">{sub}</div>}</div>
          {actions && <div className="row wrap">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}
export function Kpi({ label, value, hint, icon, tone, onClick, to }: { label: string; value: ReactNode; hint?: ReactNode; icon?: IconName; tone?: string; onClick?: () => void; to?: string }) {
  const body = (
    <div className="row top between gap12">
      <div style={{ minWidth: 0 }}>
        <div className="kpi-label">{label}</div>
        <div className="kpi-value num">{value}</div>
        {hint && <div className="kpi-hint">{hint}</div>}
      </div>
      {icon && <span className="kpi-icon" style={tone ? toneStyle(tone) : undefined}><Icon name={icon} size={18} /></span>}
    </div>
  );
  if (to) return <Link to={to} className="card kpi clickable" style={{ color: 'inherit' }}>{body}</Link>;
  return <section className={`card kpi ${onClick ? 'clickable' : ''}`} onClick={onClick} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined}>{body}</section>;
}
const TONES: Record<string, [string, string]> = { green: ['#DCFCE7', '#166534'], amber: ['#FEF3C7', '#92400E'], red: ['#FEE2E2', '#991B1B'], blue: ['#E6ECFF', '#1E3FBF'], orange: ['#FFEDD5', '#9A3412'], sky: ['#E0F2FE', '#075985'] };
const toneStyle = (t: string) => (TONES[t] ? { background: TONES[t][0], color: TONES[t][1] } : undefined);

/* ---------------- Pills / avatar ---------------- */
export function Pill({ children, color = 'gray', dot = true, title }: { children: ReactNode; color?: string; dot?: boolean; title?: string }) {
  return <span className={`pill ${color}`} title={title}>{dot && <span className="dot" aria-hidden />}{children}</span>;
}
export function Avatar({ name, src, size = 32 }: { name?: string | null; src?: string | null; size?: number }) {
  return (
    <span className={`avatar ${avatarTone(name)}`} style={{ width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.36)) }} aria-hidden>
      {src ? <img src={src} alt="" /> : initials(name)}
    </span>
  );
}
export function Person({ name, sub, src, to, size = 32 }: { name?: string | null; sub?: ReactNode; src?: string | null; to?: string; size?: number }) {
  const inner = (
    <span className="person">
      <Avatar name={name} src={src} size={size} />
      <span style={{ minWidth: 0 }}>
        <span className="cell-main" style={{ display: 'block' }}>{name || '—'}</span>
        {sub && <span className="cell-sub" style={{ display: 'block' }}>{sub}</span>}
      </span>
    </span>
  );
  return to ? <Link to={to} style={{ color: 'inherit' }}>{inner}</Link> : inner;
}

/* ---------------- Form fields ---------------- */
type FieldProps = { label?: ReactNode; required?: boolean; hint?: ReactNode; error?: string | null; className?: string; span?: 1 | 2 | 3 | 'all' };
const spanCls = (span?: FieldProps['span']) => (span === 'all' ? 'spanall' : span === 2 ? 'span2' : span === 3 ? 'span3' : '');
export function Field({ label, required, hint, error, className = '', span, children, htmlFor }: FieldProps & { children: ReactNode; htmlFor?: string }) {
  return (
    <div className={`field ${spanCls(span)} ${className}`}>
      {label && <label htmlFor={htmlFor}>{label}{required && <span className="req"> *</span>}</label>}
      {children}
      {error ? <span className="err" role="alert">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}
export function TextInput({ label, required, hint, error, span, className = '', lg, ...rest }: FieldProps & InputHTMLAttributes<HTMLInputElement> & { lg?: boolean }) {
  const id = useId();
  return (
    <Field label={label} required={required} hint={hint} error={error} span={span} htmlFor={id} className={className}>
      <input id={id} className={`input ${lg ? 'lg' : ''}`} aria-invalid={!!error} required={required} {...rest} />
    </Field>
  );
}
export function TextArea({ label, required, hint, error, span, className = '', ...rest }: FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return (
    <Field label={label} required={required} hint={hint} error={error} span={span} htmlFor={id} className={className}>
      <textarea id={id} className="textarea" aria-invalid={!!error} required={required} {...rest} />
    </Field>
  );
}
type Opt = string | { value: string | number; label: string };
export function SelectInput({ label, required, hint, error, span, options, placeholder, className = '', ...rest }: FieldProps & SelectHTMLAttributes<HTMLSelectElement> & { options: Opt[]; placeholder?: string }) {
  const id = useId();
  return (
    <Field label={label} required={required} hint={hint} error={error} span={span} htmlFor={id} className={className}>
      <select id={id} className="select" aria-invalid={!!error} required={required} {...rest}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => typeof o === 'string' ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </Field>
  );
}
export function Checkbox({ label, checked, onChange, disabled }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return <label className="check"><input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />{label}</label>;
}
export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" className="toggle" aria-pressed={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}><span /></button>;
}
export function ToggleRow({ title, desc, checked, onChange, disabled }: { title: ReactNode; desc?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="toggle-row">
      <div><div className="t">{title}</div>{desc && <div className="d">{desc}</div>}</div>
      <Toggle checked={checked} onChange={onChange} label={typeof title === 'string' ? title : 'Toggle'} disabled={disabled} />
    </div>
  );
}
export function SearchInput({ value, onChange, placeholder = 'Search', className = '', style }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string; style?: React.CSSProperties }) {
  return (
    <label className={`search ${className}`} style={style}>
      <Icon name="search" size={16} />
      <input type="search" value={value} placeholder={placeholder} aria-label={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: (T | { value: T; label: ReactNode })[]; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => {
        const v = (typeof o === 'string' ? o : o.value) as T; const l = typeof o === 'string' ? o : o.label;
        return <button type="button" key={v} aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>;
      })}
    </div>
  );
}
export function Tabs<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {options.map((o) => <button key={o.value} role="tab" type="button" aria-selected={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  );
}
export function Chip({ active, onClick, children, count }: { active?: boolean; onClick?: () => void; children: ReactNode; count?: number | string }) {
  return <button type="button" className="chip" aria-pressed={!!active} onClick={onClick}>{children}{count !== undefined && <span className="n">{typeof count === 'number' ? count.toLocaleString('en-IN') : count}</span>}</button>;
}

/** File upload: click or drag a file; calls onUploaded with the stored URL. */
export function FileDrop({ label, hint = 'PNG, JPG or PDF, up to 10 MB', value, onUploaded, accept, required, error }: { label?: string; hint?: string; value?: string | null; onUploaded: (url: string | null, name?: string) => void; accept?: string; required?: boolean; error?: string | null }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false); const [drag, setDrag] = useState(false); const [name, setName] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null);
  const toast = useToast();
  async function take(f?: File | null) {
    if (!f) return;
    setBusy(true); setErr(null);
    try { const r = await uploadFile(f); setName(r.name); onUploaded(r.url, r.name); }
    catch (e: any) { setErr(e.message); toast.error(e.message); } finally { setBusy(false); }
  }
  return (
    <Field label={label} required={required} error={error || err}>
      {value ? (
        <div className="row wrap">
          <a className="file-chip" href={value} target="_blank" rel="noreferrer"><Icon name="file" size={15} />{name || value.split('/').pop()}</a>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setName(null); onUploaded(null); }}>Remove</button>
        </div>
      ) : (
        <button type="button" className={`dropzone ${drag ? 'drag' : ''}`} onClick={() => ref.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); take(e.dataTransfer.files?.[0]); }}>
          {busy ? <span className="spinner" /> : <Icon name="upload" size={20} />}
          <span>Click to upload or drag and drop</span><span className="muted">{hint}</span>
        </button>
      )}
      <input ref={ref} type="file" hidden accept={accept} onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} />
    </Field>
  );
}

/* ---------------- Feedback ---------------- */
export function Banner({ tone = 'info', icon, children, action }: { tone?: 'info' | 'warn' | 'danger' | 'ok' | 'violet' | 'gray'; icon?: IconName; children: ReactNode; action?: ReactNode }) {
  const ic: IconName = icon || (tone === 'danger' || tone === 'warn' ? 'alert' : tone === 'ok' ? 'checkCircle' : 'info');
  return <div className={`banner ${tone}`} role={tone === 'danger' ? 'alert' : undefined}><Icon name={ic} size={17} /><div className="grow">{children}</div>{action}</div>;
}
export function Empty({ icon = 'inbox', title, children, action }: { icon?: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="empty"><span className="ei"><Icon name={icon} size={22} /></span><div className="et">{title}</div>{children && <div>{children}</div>}{action}</div>;
}
export const Spinner = () => <span className="spinner" role="status" aria-label="Loading" />;
export const Loading = () => <div className="loading-block"><Spinner /></div>;
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return <Empty icon="alert" title="Couldn't load this">{message}{onRetry && <div className="mt8"><Button size="sm" onClick={onRetry} icon="refresh">Try again</Button></div>}</Empty>;
}
export function Progress({ value, max, tone }: { value: number; max: number; tone?: 'warn' | 'danger' | 'ok' }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  const t = tone || (pct >= 100 ? 'danger' : pct >= 90 ? 'warn' : undefined);
  return <div className={`progress ${t || ''}`} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${pct}%` }} /></div>;
}

/* ---------------- Modal / Drawer ---------------- */
export function Modal({ open, onClose, title, sub, children, footer, size = 'md', footLeft }: { open: boolean; onClose: () => void; title: ReactNode; sub?: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl'; footLeft?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey); const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className={`modal ${size}`} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
        <div className="modal-head">
          <div><h2>{title}</h2>{sub && <div className="sub">{sub}</div>}</div>
          <IconButton icon="x" label="Close" className="plain" onClick={onClose} />
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footLeft && <span className="left">{footLeft}</span>}{footer}</div>}
      </section>
    </div>, document.body,
  );
}
export function Drawer({ open, onClose, title, children, actions }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; actions?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey); return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="overlay drawer-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="drawer" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
        <div className="row between" style={{ padding: '18px 20px', borderBottom: '1px solid var(--border)' }}>
          <h2 style={{ fontSize: 18, fontWeight: 800 }}>{title}</h2>
          <div className="row">{actions}<IconButton icon="x" label="Close" className="plain" onClick={onClose} /></div>
        </div>
        <div className="drawer-body">{children}</div>
      </section>
    </div>, document.body,
  );
}

/** Confirmation dialog with optional mandatory reason. */
export function ConfirmDialog({ open, onClose, onConfirm, title, message, confirmLabel = 'Confirm', danger, reasonLabel, reasonRequired }: {
  open: boolean; onClose: () => void; onConfirm: (reason: string) => Promise<void> | void; title: string; message?: ReactNode; confirmLabel?: string; danger?: boolean; reasonLabel?: string; reasonRequired?: boolean;
}) {
  const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (open) { setReason(''); setErr(null); } }, [open]);
  async function go() {
    if (reasonRequired && !reason.trim()) { setErr('Enter a reason'); return; }
    setBusy(true);
    try { await onConfirm(reason.trim()); onClose(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant={danger ? 'danger' : 'primary'} loading={busy} onClick={go}>{confirmLabel}</Button></>}>
      {message && <div className="slate">{message}</div>}
      {reasonLabel && <TextArea label={reasonLabel} required={reasonRequired} value={reason} onChange={(e) => setReason(e.target.value)} error={err} />}
      {!reasonLabel && err && <Banner tone="danger">{err}</Banner>}
    </Modal>
  );
}

/* ---------------- Table helpers ---------------- */
export function Pagination({ page, pageSize, total, onPage, onPageSize }: { page: number; pageSize: number; total: number; onPage: (p: number) => void; onPageSize?: (n: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total ? (page - 1) * pageSize + 1 : 0; const to = Math.min(total, page * pageSize);
  const nums: number[] = [];
  for (let p = Math.max(1, page - 2); p <= Math.min(pages, page + 2); p++) nums.push(p);
  return (
    <div className="pager">
      <div className="row gap12">
        <span>Showing {from.toLocaleString('en-IN')}–{to.toLocaleString('en-IN')} of {total.toLocaleString('en-IN')}</span>
        {onPageSize && (
          <label className="row gap4 hide-mobile">Rows
            <select className="select" style={{ height: 32, width: 72 }} value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>
              {[25, 50, 100].map((n) => <option key={n}>{n}</option>)}
            </select>
          </label>
        )}
      </div>
      <div className="pages">
        <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
        {nums.map((p) => <button type="button" key={p} aria-current={p === page ? 'page' : undefined} onClick={() => onPage(p)}>{p}</button>)}
        <button type="button" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
      </div>
    </div>
  );
}

/* ---------------- Toasts ---------------- */
type Toast = { id: number; msg: string; kind: 'success' | 'error' | 'info' };
const ToastCtx = createContext<{ success: (m: string) => void; error: (m: string) => void; info: (m: string) => void }>({ success: () => {}, error: () => {}, info: () => {} });
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((msg: string, kind: Toast['kind']) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, msg, kind }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 4200);
  }, []);
  const api = useRef({ success: (m: string) => push(m, 'success'), error: (m: string) => push(m, 'error'), info: (m: string) => push(m, 'info') }).current;
  return (
    <ToastCtx.Provider value={api}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            <span className="ti"><Icon name={t.kind === 'error' ? 'alert' : t.kind === 'success' ? 'checkCircle' : 'info'} size={18} /></span>{t.msg}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/** Small definition list. */
export function KV({ items }: { items: [ReactNode, ReactNode][] }) {
  return <dl className="kv">{items.map(([k, v], i) => <div key={i} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v ?? '—'}</dd></div>)}</dl>;
}

/** Popover menu anchored to a trigger. */
export function Menu({ trigger, children, align = 'right' }: { trigger: (open: () => void) => ReactNode; children: (close: () => void) => ReactNode; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false); const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const fn = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', fn); return () => document.removeEventListener('mousedown', fn);
  }, [open]);
  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-flex' }}>
      {trigger(() => setOpen((o) => !o))}
      {open && <div className="menu-pop" style={align === 'left' ? { left: 0, right: 'auto' } : undefined}>{children(() => setOpen(false))}</div>}
    </div>
  );
}
