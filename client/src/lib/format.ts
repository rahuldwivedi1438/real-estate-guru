// Formatting per PRD §7.4: ₹ with Indian digit grouping, DD-MMM-YYYY dates, IST times.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const inr = (n: number | null | undefined, opts: { sym?: boolean } = {}) =>
  n === null || n === undefined || Number.isNaN(Number(n)) ? '—' : `${opts.sym === false ? '' : '₹ '}${Math.round(Number(n)).toLocaleString('en-IN')}`;
export const num = (n: number | null | undefined) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('en-IN'));

/** Compact rupees: ₹ 46.2 Cr, ₹ 38.6 L, ₹ 72,400 */
export function inrShort(n: number | null | undefined) {
  if (n === null || n === undefined) return '—';
  const v = Number(n); const a = Math.abs(v);
  if (a >= 1e7) return `₹ ${(v / 1e7).toFixed(a >= 1e9 ? 0 : 2).replace(/\.?0+$/, '')} Cr`;
  if (a >= 1e5) return `₹ ${(v / 1e5).toFixed(1).replace(/\.0$/, '')} L`;
  return inr(v);
}
export const budget = (min?: number | null, max?: number | null) => {
  if (!min && !max) return '—';
  if (min && max && min !== max) return `${inrShort(min)} – ${inrShort(max).replace('₹ ', '')}`;
  return inrShort(max || min);
};

function parse(d?: string | null) {
  if (!d) return null;
  const s = d.length === 10 ? `${d}T00:00:00` : d.replace(' ', 'T');
  const dt = new Date(s);
  return Number.isNaN(dt.getTime()) ? null : dt;
}
/** 30-Nov-2026 */
export function date(d?: string | null) {
  const x = parse(d); if (!x) return '—';
  return `${String(x.getDate()).padStart(2, '0')}-${MONTHS[x.getMonth()]}-${x.getFullYear()}`;
}
/** 30 Nov */
export function shortDate(d?: string | null) { const x = parse(d); if (!x) return '—'; return `${x.getDate()} ${MONTHS[x.getMonth()]}`; }
export function time(d?: string | null) {
  const x = parse(d); if (!x || !d || d.length <= 10) return '';
  let h = x.getHours(); const m = String(x.getMinutes()).padStart(2, '0'); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
  return `${h}:${m} ${ap}`;
}
export function dateTime(d?: string | null) { const t = time(d); return t ? `${date(d)}, ${t}` : date(d); }
export const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const nowLocal = () => { const d = new Date(); return `${todayStr()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:00`; };

/** "Today, 4:30 PM" / "Tomorrow, 11:00 AM" / "Overdue · 28 Nov" / "2 Dec, 10:00 AM" */
export function followUp(d?: string | null) {
  const x = parse(d); if (!x) return '—';
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const day = new Date(x); day.setHours(0, 0, 0, 0);
  const diff = Math.round((day.getTime() - t.getTime()) / 86400000);
  const tm = time(d);
  if (diff < 0) return `Overdue · ${shortDate(d)}`;
  if (diff === 0) return `Today${tm ? `, ${tm}` : ''}`;
  if (diff === 1) return `Tomorrow${tm ? `, ${tm}` : ''}`;
  return `${shortDate(d)}${tm ? `, ${tm}` : ''}`;
}
export function isOverdue(d?: string | null) { const x = parse(d); if (!x) return false; const t = new Date(); t.setHours(0, 0, 0, 0); return x < t; }

export function ago(d?: string | null) {
  const x = parse(d); if (!x) return '';
  const s = Math.round((Date.now() - x.getTime()) / 1000);
  if (s < 60) return 'just now'; if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`; if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return date(d);
}
export const initials = (name?: string | null) => (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
export const avatarTone = (name?: string | null) => `c${((name || '').split('').reduce((a, c) => a + c.charCodeAt(0), 0) % 6) + 1}`;
export const plural = (n: number, w: string, p?: string) => `${num(n)} ${n === 1 ? w : p || `${w}s`}`;
export const mobileDigits = (m?: string | null) => String(m || '').replace(/\D/g, '').slice(-10);
export const telHref = (m?: string | null) => `tel:+91${mobileDigits(m)}`;
export const waHref = (m?: string | null, text = '') => `https://wa.me/91${mobileDigits(m)}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
