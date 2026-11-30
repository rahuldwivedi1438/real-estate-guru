// Shared types/helpers for the Leads module.
import type { ReactNode } from 'react';
import { Icon } from '../../../components/Icon';
import { Checkbox, Menu } from '../../../components/ui';
import type { CompanySettings } from '../../../lib/meta';

export type Lead = {
  id: number; code: string; name: string | null; mobile: string; whatsapp: string | null; alt_mobile: string | null; email: string | null;
  address: string | null; city: string | null; project_ids: number[]; projects: string[]; unit_type: string | null;
  budget_min: number | null; budget_max: number | null; location_pref: string | null; purpose: string | null; timeline: string | null;
  source: string | null; campaign: string | null; assignee_id?: number | null; assignee_name?: string | null; created_by: number | null;
  status: string; sub_status: string | null; priority: string; next_followup: string | null; site_visit_status: string | null; site_visit_at: string | null;
  token_status: string | null; consent: number; last_activity: string | null; created_at: string; updated_at: string;
};

export const PRIORITIES = ['Hot', 'Warm', 'Cold'];
export const PURPOSES = ['Self-use', 'Investment'];
export const TIMELINES = ['Immediate', '1–3 months', '3–6 months', '6+ months'];
export const CREATED_PRESETS = [
  { value: '', label: 'Any time' }, { value: 'today', label: 'Today' }, { value: 'yesterday', label: 'Yesterday' }, { value: 'week', label: 'This week' },
  { value: '7d', label: 'Last 7 days' }, { value: 'month', label: 'This month' }, { value: 'lastmonth', label: 'Last month' }, { value: 'year', label: 'This year' },
  { value: 'custom', label: 'Custom range' },
];

export const closedStatusNames = (s?: CompanySettings | null) => (s?.leadStatuses || []).filter((x) => x.closes).map((x) => x.name);

/** "YYYY-MM-DD HH:MM:SS" → value for <input type="datetime-local"> */
export const toLocalInput = (d?: string | null) => (d ? d.slice(0, 16).replace(' ', 'T') : '');
export function inDays(days: number, hh = 11) {
  const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hh, 0, 0, 0);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Multi-select filter dropdown (chip with count). */
export function FilterMenu({ label, options, value, onChange }: { label: string; options: { value: string; label: ReactNode }[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <Menu align="left" trigger={(open) => (
      <button type="button" className="chip" aria-pressed={value.length > 0} onClick={open}>
        {label}{value.length > 0 && <span className="n">{value.length}</span>}<Icon name="chevronDown" size={14} />
      </button>
    )}>
      {() => (
        <div style={{ maxHeight: 300, overflowY: 'auto', padding: 4, minWidth: 220 }}>
          {options.map((o) => (
            <div key={o.value} style={{ padding: '6px 6px' }}>
              <Checkbox label={o.label} checked={value.includes(o.value)} onChange={(c) => onChange(c ? [...value, o.value] : value.filter((x) => x !== o.value))} />
            </div>
          ))}
          {value.length > 0 && <button type="button" style={{ color: 'var(--primary-ink)', fontWeight: 600 }} onClick={() => onChange([])}>Clear</button>}
        </div>
      )}
    </Menu>
  );
}

/** Minimal RFC-4180 CSV parser (quotes, commas, newlines). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let q = false;
  const t = text.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}
export function csvDownload(name: string, rows: (string | number | null | undefined)[][]) {
  const esc = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const blob = new Blob(['﻿' + rows.map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export const IMPORT_FIELDS: { key: string; label: string; required?: boolean; aliases: string[] }[] = [
  { key: 'mobile', label: 'Mobile number', required: true, aliases: ['mobile', 'phone', 'mobile number', 'contact', 'number'] },
  { key: 'name', label: 'Name', aliases: ['name', 'lead name', 'full name', 'customer'] },
  { key: 'email', label: 'Email', aliases: ['email', 'e-mail', 'email id'] },
  { key: 'alt_mobile', label: 'Alternate number', aliases: ['alternate number', 'alt mobile', 'alternate'] },
  { key: 'city', label: 'City', aliases: ['city'] },
  { key: 'address', label: 'Address', aliases: ['address'] },
  { key: 'projects', label: 'Projects', aliases: ['project', 'projects', 'interested project'] },
  { key: 'unit_type', label: 'Unit type', aliases: ['unit type', 'unit', 'bhk', 'configuration'] },
  { key: 'budget_min', label: 'Budget from', aliases: ['budget from', 'budget min', 'min budget'] },
  { key: 'budget_max', label: 'Budget to', aliases: ['budget to', 'budget max', 'budget', 'max budget'] },
  { key: 'purpose', label: 'Purpose', aliases: ['purpose'] },
  { key: 'timeline', label: 'Timeline', aliases: ['timeline', 'buying timeline'] },
  { key: 'source', label: 'Source', aliases: ['source', 'lead source'] },
  { key: 'campaign', label: 'Campaign', aliases: ['campaign'] },
  { key: 'priority', label: 'Priority', aliases: ['priority', 'temperature'] },
  { key: 'status', label: 'Status', aliases: ['status', 'lead status'] },
  { key: 'next_followup', label: 'Next follow-up (YYYY-MM-DD HH:MM)', aliases: ['next follow-up', 'follow-up', 'followup', 'next followup'] },
];
