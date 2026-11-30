// Fetch wrapper: bearer token, JSON, typed errors. 401 → session cleared and redirected to login.
export class ApiError extends Error {
  status: number; data: Record<string, unknown>;
  constructor(status: number, message: string, data: Record<string, unknown> = {}) { super(message); this.status = status; this.data = data; }
}

const TOKEN_KEY = 'reg_token';
export const tokenStore = {
  get: () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } },
  set: (t: string) => { try { localStorage.setItem(TOKEN_KEY, t); } catch { /* ignore */ } },
  clear: () => { try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } },
};

let onUnauthorized: ((msg: string) => void) | null = null;
export const setUnauthorizedHandler = (fn: (msg: string) => void) => { onUnauthorized = fn; };

type Opts = { method?: string; body?: unknown; query?: Record<string, unknown>; raw?: boolean };

export function qs(query?: Record<string, unknown>) {
  if (!query) return '';
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) continue;
    p.set(k, Array.isArray(v) ? v.join(',') : String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

export async function api<T = any>(path: string, opts: Opts = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const t = tokenStore.get();
  if (t) headers.Authorization = `Bearer ${t}`;
  let body: BodyInit | undefined;
  if (opts.body instanceof FormData) body = opts.body;
  else if (opts.body !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.body); }
  const res = await fetch(`/api${path}${qs(opts.query)}`, { method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'), headers, body });
  if (opts.raw) {
    if (!res.ok) throw new ApiError(res.status, 'Download failed');
    return res as unknown as T;
  }
  const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (data as any).error || `Request failed (${res.status})`;
    if (res.status === 401 && !path.startsWith('/auth/otp')) { tokenStore.clear(); onUnauthorized?.(msg); }
    throw new ApiError(res.status, msg, data as Record<string, unknown>);
  }
  return data as T;
}

export const get = <T = any>(path: string, query?: Record<string, unknown>) => api<T>(path, { query });
export const post = <T = any>(path: string, body: unknown = {}) => api<T>(path, { method: 'POST', body });
export const put = <T = any>(path: string, body: unknown = {}) => api<T>(path, { method: 'PUT', body });
export const patch = <T = any>(path: string, body: unknown = {}) => api<T>(path, { method: 'PATCH', body });
export const del = <T = any>(path: string, body?: unknown) => api<T>(path, { method: 'DELETE', body });

/** Upload a File; returns { url, name, size }. */
export async function uploadFile(file: File): Promise<{ url: string; name: string; size: number }> {
  const fd = new FormData(); fd.append('file', file);
  return api('/uploads', { method: 'POST', body: fd });
}

/** Download a file from an authenticated endpoint (CSV exports, invoices). */
export async function download(path: string, query?: Record<string, unknown>, fallbackName = 'export.csv') {
  const res = await api<Response>(path, { query, raw: true });
  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') || '';
  const name = /filename="?([^"]+)"?/.exec(cd)?.[1] || fallbackName;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
