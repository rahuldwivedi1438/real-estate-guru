// Small lead actions: assign/reassign (single + bulk), schedule follow-up, log call/visit/note, map projects (bulk).
import { useEffect, useState } from 'react';
import { Banner, Button, Chip, Field, Modal, SelectInput, TextArea, TextInput, useToast } from '../../../components/ui';
import { post } from '../../../lib/api';
import { useMeta } from '../../../lib/meta';
import { inDays } from './shared';

export function AssignModal({ open, onClose, ids, current, onDone }: { open: boolean; onClose: () => void; ids: number[]; current?: number | null; onDone: () => void }) {
  const { meta } = useMeta(); const toast = useToast();
  const [to, setTo] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (open) { setTo(current ? String(current) : ''); setErr(null); } }, [open, current]);
  const people = (meta?.employees || []).filter((e) => e.status === 'Active' && meta?.assignable.includes(e.id));
  async function save() {
    setBusy(true); setErr(null);
    try {
      if (ids.length === 1) await post(`/leads/${ids[0]}/assign`, { assignee_id: to ? Number(to) : null });
      else { const r = await post('/leads/bulk', { ids, action: 'assign', assignee_id: to ? Number(to) : null }); toast.success(`${r.done} lead${r.done === 1 ? '' : 's'} reassigned`); }
      if (ids.length === 1) toast.success(to ? 'Lead assigned' : 'Lead unassigned');
      onDone(); onClose();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title={ids.length > 1 ? `Assign ${ids.length} leads` : current ? 'Reassign lead' : 'Assign lead'} size="sm"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="assign" loading={busy} onClick={save}>Assign</Button></>}>
      <SelectInput label="Assign to" value={to} placeholder="Unassigned" options={people.map((e) => ({ value: e.id, label: `${e.name} · ${e.role}` }))} onChange={(e) => setTo(e.target.value)}
        hint="Only people in your reporting tree are listed. The previous assignee loses access immediately; history is kept." />
      {err && <Banner tone="danger">{err}</Banner>}
    </Modal>
  );
}

export function FollowupModal({ open, onClose, leadId, onDone }: { open: boolean; onClose: () => void; leadId: number; onDone: () => void }) {
  const toast = useToast();
  const [at, setAt] = useState(''); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (open) { setAt(inDays(1)); setNote(''); setErr(null); } }, [open]);
  async function save() {
    if (!at) { setErr('Pick date and time'); return; }
    setBusy(true); setErr(null);
    try { await post(`/leads/${leadId}/followup`, { at, note }); toast.success('Follow-up scheduled'); onDone(); onClose(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title="Schedule follow-up" size="sm"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="clock" loading={busy} onClick={save}>Schedule</Button></>}>
      <div className="row wrap">
        {[['Today 6 PM', 0, 18], ['Tomorrow 11 AM', 1, 11], ['In 3 days', 3, 11], ['Next week', 7, 11]].map(([l, d, hh]) => (
          <Chip key={l as string} active={at === inDays(d as number, hh as number)} onClick={() => setAt(inDays(d as number, hh as number))}>{l}</Chip>
        ))}
      </div>
      <TextInput label="Date & time" type="datetime-local" required value={at} onChange={(e) => setAt(e.target.value)} />
      <TextInput label="Note" placeholder="e.g. Confirm Sunday site visit" value={note} onChange={(e) => setNote(e.target.value)} />
      {err && <Banner tone="danger">{err}</Banner>}
    </Modal>
  );
}

const ACT = [{ value: 'call', label: 'Call' }, { value: 'visit', label: 'Visit / meeting' }, { value: 'note', label: 'Note' }];
export function LogActivityModal({ open, onClose, leadId, initialType = 'call', onDone }: { open: boolean; onClose: () => void; leadId: number; initialType?: string; onDone: () => void }) {
  const toast = useToast();
  const [type, setType] = useState(initialType); const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (open) { setType(initialType); setText(''); setErr(null); } }, [open, initialType]);
  async function save() {
    if (type === 'note' && !text.trim()) { setErr('Write the note'); return; }
    setBusy(true); setErr(null);
    try { await post(`/leads/${leadId}/activity`, { type, text }); toast.success('Logged on the lead timeline'); onDone(); onClose(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title="Log activity" size="sm"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="save" loading={busy} onClick={save}>Save</Button></>}>
      <Field label="Type"><div className="seg">{ACT.map((a) => <button key={a.value} type="button" aria-pressed={type === a.value} onClick={() => setType(a.value)}>{a.label}</button>)}</div></Field>
      <TextArea label={type === 'note' ? 'Note' : 'Outcome'} required={type === 'note'} value={text} onChange={(e) => setText(e.target.value)} placeholder={type === 'call' ? 'e.g. Interested in 2 BHK, wants price list' : ''} />
      {err && <Banner tone="danger">{err}</Banner>}
    </Modal>
  );
}

export function MapProjectModal({ open, onClose, ids, onDone }: { open: boolean; onClose: () => void; ids: number[]; onDone: () => void }) {
  const { meta } = useMeta(); const toast = useToast();
  const [sel, setSel] = useState<number[]>([]); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (open) { setSel([]); setErr(null); } }, [open]);
  const projects = (meta?.projects || []).filter((p) => ['Open for sale', 'Pre-launch'].includes(p.status));
  async function save() {
    if (!sel.length) { setErr('Pick at least one project'); return; }
    setBusy(true); setErr(null);
    try { const r = await post('/leads/bulk', { ids, action: 'map', project_ids: sel }); toast.success(`Projects mapped to ${r.done} lead${r.done === 1 ? '' : 's'}`); onDone(); onClose(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title={`Map project · ${ids.length} lead${ids.length === 1 ? '' : 's'}`} size="sm"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="building" loading={busy} onClick={save}>Map project</Button></>}>
      <Field label="Projects" hint="Added to each lead's interested projects. Only Open for sale and Pre-launch projects are listed.">
        <div className="row wrap">{projects.map((p) => <Chip key={p.id} active={sel.includes(p.id)} onClick={() => setSel((x) => (x.includes(p.id) ? x.filter((y) => y !== p.id) : [...x, p.id]))}>{p.name}</Chip>)}</div>
      </Field>
      {err && <Banner tone="danger">{err}</Banner>}
    </Modal>
  );
}
