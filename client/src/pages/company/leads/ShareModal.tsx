// Share project details & company links (PRD §7.1; design: ad-share, m-share-sheet).
// Opens the user's own WhatsApp / email / device share sheet — the platform sends nothing itself. Every share is logged on the lead.
import { useEffect, useMemo, useState } from 'react';
import { Banner, Button, Checkbox, Loading, Modal, useToast } from '../../../components/ui';
import { get, post } from '../../../lib/api';
import { waHref } from '../../../lib/format';

type Item = { key: string; label: string; detail?: string; url?: string };
type Proj = { id: number; name: string; location: string; city: string; rera: string | null; status: string; mapped: boolean; items: Item[] };
type Opts = { lead: { id: number; name: string | null; mobile: string; whatsapp: string | null; email: string | null }; projects: Proj[]; links: { label: string; url: string }[]; company: string; sender: string };

const abs = (u?: string) => (!u || u === '#' ? '' : u.startsWith('/') ? `${window.location.origin}${u}` : u);

export function ShareModal({ open, onClose, leadId, onShared }: { open: boolean; onClose: () => void; leadId: number; onShared?: () => void }) {
  const toast = useToast();
  const [o, setO] = useState<Opts | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sel, setSel] = useState<Record<number, string[]>>({});
  const [links, setLinks] = useState<string[]>([]);
  const [showOthers, setShowOthers] = useState(false);

  useEffect(() => {
    if (!open) return;
    setO(null); setErr(null); setShowOthers(false);
    get<Opts>(`/leads/${leadId}/share-options`).then((r) => {
      setO(r);
      setSel(Object.fromEntries(r.projects.filter((p) => p.mapped).map((p) => [p.id, p.items.map((i) => i.key)])));
      setLinks([]);
    }).catch((e) => setErr(e.message));
  }, [open, leadId]);

  const message = useMemo(() => {
    if (!o) return '';
    const first = (o.lead.name || '').split(' ')[0] || 'there';
    const lines = [`Hi ${first}, as discussed here are the details:`];
    for (const p of o.projects.filter((x) => sel[x.id])) {
      lines.push('', `*${p.name}*${p.location ? `, ${p.location}` : ''}${p.rera ? ` · RERA ${p.rera}` : ''}`);
      for (const it of p.items.filter((i) => sel[p.id].includes(i.key))) lines.push(`• ${it.label}: ${abs(it.url) || it.detail || ''}`);
    }
    const ls = o.links.filter((l) => links.includes(l.label));
    if (ls.length) lines.push('', 'Follow us:', ...ls.map((l) => `• ${l.label}: ${l.url}`));
    lines.push('', `— ${o.sender.split(' ')[0]}, ${o.company}`);
    return lines.join('\n');
  }, [o, sel, links]);

  const chosenProjects = o ? o.projects.filter((p) => sel[p.id]) : [];
  const empty = !chosenProjects.length && !links.length;

  async function log(channel: string) {
    if (!o) return;
    try {
      await post(`/leads/${leadId}/share`, { channel, projects: chosenProjects.map((p) => ({ id: p.id, name: p.name, items: p.items.filter((i) => sel[p.id].includes(i.key)).map((i) => i.label) })), links });
      onShared?.();
    } catch (e: any) { toast.error(e.message); }
  }
  async function go(channel: 'WhatsApp' | 'Email' | 'Copy' | 'Other app') {
    if (empty || !o) { setErr('Pick at least one project or link to share'); return; }
    if (channel === 'WhatsApp') window.open(waHref(o.lead.whatsapp || o.lead.mobile, message), '_blank', 'noopener');
    if (channel === 'Email') {
      if (!o.lead.email) { setErr('This lead has no email address'); return; }
      window.location.href = `mailto:${o.lead.email}?subject=${encodeURIComponent(`Project details from ${o.company}`)}&body=${encodeURIComponent(message)}`;
    }
    if (channel === 'Copy') { try { await navigator.clipboard.writeText(message); } catch { /* ignore */ } toast.success('Message copied'); }
    if (channel === 'Other app') {
      if (!navigator.share) { setErr('Your browser has no share sheet — use WhatsApp, Email or Copy'); return; }
      try { await navigator.share({ text: message }); } catch { return; }
    }
    await log(channel);
    if (channel !== 'Copy') toast.success(`Shared via ${channel} · logged on the lead`);
    onClose();
  }

  const toggleProject = (p: Proj, on: boolean) => setSel((s) => { const n = { ...s }; if (on) n[p.id] = p.items.map((i) => i.key); else delete n[p.id]; return n; });
  const toggleItem = (p: Proj, key: string, on: boolean) => setSel((s) => {
    const cur = s[p.id] || []; const next = on ? [...cur, key] : cur.filter((k) => k !== key);
    const n = { ...s }; n[p.id] = next; return n;
  });

  const renderProject = (p: Proj) => (
    <div key={p.id} className="card tight" style={{ boxShadow: 'none', background: sel[p.id] ? 'var(--primary-tint)' : '#fff' }}>
      <Checkbox label={<b>{p.name}{p.location ? <span className="muted" style={{ fontWeight: 400 }}> · {p.location}</span> : null}</b>} checked={!!sel[p.id]} onChange={(v) => toggleProject(p, v)} />
      {sel[p.id] && (
        <div className="row wrap" style={{ marginTop: 10, paddingLeft: 24, gap: 14 }}>
          {p.items.length ? p.items.map((i) => <Checkbox key={i.key} label={i.label} checked={sel[p.id].includes(i.key)} onChange={(v) => toggleItem(p, i.key, v)} />)
            : <span className="small muted">No items marked shareable for this project — name and RERA only.</span>}
        </div>
      )}
    </div>
  );

  const mapped = o?.projects.filter((p) => p.mapped) || [];
  const others = o?.projects.filter((p) => !p.mapped) || [];
  return (
    <Modal open={open} onClose={onClose} title={`Share with ${o?.lead.name || 'lead'}`} sub="Only items marked shareable by Admin are listed" size="lg"
      footLeft="Sent from your own WhatsApp or email · logged on the lead"
      footer={o ? <>
        <Button icon="copy" onClick={() => go('Copy')}>Copy</Button>
        <Button icon="mail" onClick={() => go('Email')}>Email</Button>
        {typeof navigator !== 'undefined' && 'share' in navigator && <Button icon="share" onClick={() => go('Other app')}>More apps</Button>}
        <Button variant="whatsapp" icon="whatsapp" onClick={() => go('WhatsApp')}>Share via WhatsApp</Button>
      </> : undefined}>
      {!o ? (err ? <Banner tone="danger">{err}</Banner> : <Loading />) : (
        <div className="grid g2" style={{ alignItems: 'start' }}>
          <div className="col gap12">
            <div className="small strong slate">Mapped projects — all selected by default</div>
            {mapped.length ? mapped.map(renderProject) : <div className="small muted">No projects mapped to this lead yet.</div>}
            {others.length > 0 && (showOthers ? <><div className="small strong slate">Other projects</div>{others.map(renderProject)}</>
              : <Button variant="ghost" size="sm" icon="plus" onClick={() => setShowOthers(true)}>Add another project ({others.length})</Button>)}
            <div className="small strong slate mt8">Company links</div>
            <div className="row wrap" style={{ gap: 14 }}>
              {o.links.length ? o.links.map((l) => <Checkbox key={l.label} label={l.label} checked={links.includes(l.label)} onChange={(v) => setLinks((x) => (v ? [...x, l.label] : x.filter((y) => y !== l.label)))} />)
                : <span className="small muted">No company links yet — Admin adds them in Settings.</span>}
            </div>
          </div>
          <div className="col gap4">
            <div className="small strong slate">Message preview</div>
            <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'var(--font-body)', fontSize: 13, background: '#E7F8EE', border: '1px solid #CDEFD9', borderRadius: 12, padding: 14, margin: 0, maxHeight: 380, overflowY: 'auto' }}>{message}</pre>
          </div>
          {err && <div className="spanall"><Banner tone="danger">{err}</Banner></div>}
        </div>
      )}
    </Modal>
  );
}
