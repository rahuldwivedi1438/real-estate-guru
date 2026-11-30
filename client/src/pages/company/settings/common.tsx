// Shared pieces for Settings sections: data context, save helper, editable lists.
import { createContext, useContext, useState, type ReactNode } from 'react';
import { put } from '../../../lib/api';
import { useMeta, type CompanySettings } from '../../../lib/meta';
import { Button, IconButton, useToast } from '../../../components/ui';
import { Icon } from '../../../components/Icon';

export type SettingsData = {
  settings: CompanySettings & Record<string, any>;
  company: Record<string, any>;
  canEdit: boolean; isAdmin: boolean; modules: string[]; actions: string[]; baseRoles: Record<string, string>;
};
type Ctx = { data: SettingsData; setData: (d: SettingsData) => void; reload: () => Promise<void> };
export const SettingsCtx = createContext<Ctx>(null as unknown as Ctx);
export const useSettings = () => useContext(SettingsCtx);

/** Save a settings section; updates local state + shared lookups. */
export function useSaveSection() {
  const { data, setData } = useSettings();
  const { reloadMeta } = useMeta();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function save(section: string, patch: Record<string, unknown>, msg = 'Settings saved') {
    setBusy(true);
    try {
      const r = await put(`/settings/section/${section}`, patch);
      setData({ ...data, settings: r.settings });
      reloadMeta();
      toast.success(msg);
      return true;
    } catch (e: any) { toast.error(e.message); return false; } finally { setBusy(false); }
  }
  return { save, busy };
}

export function SectionTitle({ title, lede, actions }: { title: string; lede?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="row between wrap" style={{ alignItems: 'flex-end' }}>
      <div><h2 style={{ fontSize: 18, fontWeight: 800 }}>{title}</h2>{lede && <div className="slate small" style={{ marginTop: 4 }}>{lede}</div>}</div>
      {actions && <div className="row wrap">{actions}</div>}
    </div>
  );
}

export function ReadOnlyNote() {
  const { data } = useSettings();
  if (data.canEdit) return null;
  return <div className="banner gray"><Icon name="lock" size={16} />You can view these settings. Only Admin and Director can change them.</div>;
}

/** Editable list of strings (master data, statuses). */
export function StringListEditor({ items, onChange, disabled, placeholder = 'Add item', reorder }: { items: string[]; onChange: (v: string[]) => void; disabled?: boolean; placeholder?: string; reorder?: boolean }) {
  const [draft, setDraft] = useState('');
  const add = () => { const v = draft.trim(); if (!v || items.some((i) => i.toLowerCase() === v.toLowerCase())) return; onChange([...items, v]); setDraft(''); };
  const move = (i: number, d: number) => { const a = [...items]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; onChange(a); };
  return (
    <div className="col gap12">
      <div className="row wrap" style={{ gap: 8 }}>
        {items.map((it, i) => (
          <span key={it} className="chip" style={{ cursor: 'default', paddingRight: disabled ? 12 : 4 }}>
            {it}
            {!disabled && reorder && <>
              <button type="button" className="icon-btn plain" style={{ width: 22, height: 22 }} aria-label={`Move ${it} left`} onClick={() => move(i, -1)} disabled={i === 0}><Icon name="chevronLeft" size={13} /></button>
              <button type="button" className="icon-btn plain" style={{ width: 22, height: 22 }} aria-label={`Move ${it} right`} onClick={() => move(i, 1)} disabled={i === items.length - 1}><Icon name="chevronRight" size={13} /></button>
            </>}
            {!disabled && <button type="button" className="icon-btn plain" style={{ width: 22, height: 22 }} aria-label={`Remove ${it}`} onClick={() => onChange(items.filter((x) => x !== it))}><Icon name="x" size={13} /></button>}
          </span>
        ))}
        {!items.length && <span className="muted small">Nothing added yet</span>}
      </div>
      {!disabled && (
        <div className="row" style={{ maxWidth: 420 }}>
          <input className="input" value={draft} placeholder={placeholder} aria-label={placeholder} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
          <Button icon="plus" onClick={add} disabled={!draft.trim()}>Add</Button>
        </div>
      )}
    </div>
  );
}

export function MoveButtons({ index, length, onMove, label }: { index: number; length: number; onMove: (d: number) => void; label: string }) {
  return (
    <span className="row gap4">
      <IconButton icon="chevronLeft" label={`Move ${label} up`} style={{ transform: 'rotate(90deg)' }} disabled={index === 0} onClick={() => onMove(-1)} />
      <IconButton icon="chevronRight" label={`Move ${label} down`} style={{ transform: 'rotate(90deg)' }} disabled={index === length - 1} onClick={() => onMove(1)} />
    </span>
  );
}

export const PILL_COLORS = ['blue', 'violet', 'purple', 'amber', 'orange', 'green', 'red', 'gray', 'sky', 'indigo'];
