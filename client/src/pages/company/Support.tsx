// Support tickets to the platform team (PRD §6.11): raise, track status & remarks, reply.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Page } from '../../layouts/Shell';
import { Banner, Button, Chip, Drawer, Empty, ErrorState, FileDrop, Loading, Modal, PageHeader, Pill, SearchInput, SelectInput, TextArea, TextInput, useToast } from '../../components/ui';
import { Icon } from '../../components/Icon';
import { get, post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useDebounced, useFetch } from '../../lib/hooks';
import { dateTime, shortDate } from '../../lib/format';
import { statusColor } from '../../lib/meta';

const STATUSES = ['New', 'Open', 'In progress', 'Noted', 'Fixed', 'Closed'];

export default function Support() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState('');
  const [q, setQ] = useState(''); const dq = useDebounced(q);
  const { data, loading, error, reload } = useFetch<any>('/tickets', { status, q: dq });
  const [raise, setRaise] = useState(params.get('raise') !== null);
  const [openId, setOpenId] = useState<number | null>(params.get('open') ? Number(params.get('open')) : null);
  const seesAll = ['admin', 'director'].includes(user?.base || '');
  return (
    <Page>
      <PageHeader title="Support tickets" crumbs={[{ label: user?.company?.name || 'Company' }, { label: 'Support' }]}
        lede="Report an issue or share feedback with the Real eState Guru team"
        actions={data?.canRaise && <Button variant="primary" icon="plus" onClick={() => setRaise(true)}>Raise ticket</Button>} />
      <div className="row wrap">
        <Chip active={!status} onClick={() => setStatus('')} count={data?.total ?? 0}>All</Chip>
        {STATUSES.filter((s) => data?.counts?.[s]).map((s) => <Chip key={s} active={status === s} onClick={() => setStatus(s)} count={data.counts[s]}>{s}</Chip>)}
        <div className="grow" />
        <SearchInput value={q} onChange={setQ} placeholder="Search ticket or subject" style={{ width: 260 }} />
      </div>
      {!seesAll && <div className="small muted">You see the tickets you raised. Admin and Directors see all company tickets.</div>}
      {error ? <ErrorState message={error} onRetry={reload} /> : (
        <div className="table-wrap">
          {loading && !data ? <Loading /> : !data.items.length ? (
            <Empty icon="help" title={status || q ? 'No tickets match' : 'No tickets yet'} action={data.canRaise && !status && !q ? <Button variant="primary" icon="plus" onClick={() => setRaise(true)}>Raise ticket</Button> : undefined}>
              {!status && !q && 'Found a bug or need something changed? Raise a ticket and track it here.'}
            </Empty>
          ) : (
            <table className="tbl">
              <thead><tr><th>Ticket</th><th>Subject</th><th>Category</th><th>Priority</th><th>Raised by</th><th>Status</th><th>Latest remark</th><th>Updated</th></tr></thead>
              <tbody>{data.items.map((t: any) => (
                <tr key={t.id} style={{ cursor: 'pointer' }} onClick={() => setOpenId(t.id)}>
                  <td><button type="button" className="btn btn-ghost btn-sm" style={{ paddingLeft: 0, fontWeight: 700 }} onClick={(e) => { e.stopPropagation(); setOpenId(t.id); }}>{t.code}</button></td>
                  <td className="cell-main" style={{ maxWidth: 280 }}>{t.subject}</td>
                  <td>{t.category}</td>
                  <td><Pill color={statusColor(t.priority)}>{t.priority}</Pill></td>
                  <td>{t.raised_by_name}</td>
                  <td><Pill color={statusColor(t.status)}>{t.status}</Pill></td>
                  <td className="small slate" style={{ maxWidth: 260 }}>{t.latest_remark ? `${t.latest_by}: ${t.latest_remark}` : '—'}</td>
                  <td className="nowrap">{shortDate(t.updated_at)}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
      )}
      <RaiseTicket open={raise} onClose={() => { setRaise(false); if (params.get('raise') !== null) setParams({}); }} onDone={(id) => { setRaise(false); reload(); setOpenId(id); }}
        categories={data?.categories} priorities={data?.priorities} preset={params.get('raise')} />
      <TicketDrawer id={openId} onClose={() => { setOpenId(null); if (params.get('open')) setParams({}); }} onChanged={reload} />
    </Page>
  );
}

function RaiseTicket({ open, onClose, onDone, categories = ['Bug', 'Feature request', 'Billing', 'Account', 'Other'], priorities = ['Critical', 'High', 'Medium', 'Low'], preset }: {
  open: boolean; onClose: () => void; onDone: (id: number) => void; categories?: string[]; priorities?: string[]; preset: string | null;
}) {
  const toast = useToast();
  const blank = { category: preset === 'account' ? 'Account' : preset === 'billing' ? 'Billing' : 'Bug', priority: 'Medium', subject: preset === 'account' ? 'Change legal details (PAN / GSTIN / address)' : '', description: '' };
  const [f, setF] = useState(blank);
  const [files, setFiles] = useState<string[]>([]);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setF(blank); setFiles([]); setErrs({}); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  async function submit() {
    const e: Record<string, string> = {};
    if (f.subject.trim().length < 5) e.subject = 'Write a short subject (at least 5 characters)';
    if (f.description.trim().length < 10) e.description = 'Describe the issue (at least 10 characters)';
    setErrs(e); if (Object.keys(e).length) return;
    setBusy(true);
    try { const r = await post('/tickets', { ...f, attachments: files }); toast.success(`Ticket ${r.code} raised — we'll keep you posted`); onDone(r.id); }
    catch (er: any) { toast.error(er.message); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title="Raise a support ticket" size="lg"
      footLeft="You will be notified in-app and by email whenever the status changes."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="send" loading={busy} onClick={submit}>Submit ticket</Button></>}>
      <div className="field">Category <span className="req">*</span>
        <div className="row wrap">{categories.map((c) => <Chip key={c} active={f.category === c} onClick={() => setF({ ...f, category: c })}>{c}</Chip>)}</div>
      </div>
      <div className="field">Priority <span className="req">*</span>
        <div className="row wrap">{priorities.map((p) => <Chip key={p} active={f.priority === p} onClick={() => setF({ ...f, priority: p })}>{p}</Chip>)}</div>
        <span className="hint">Critical: 4 h · High: 1 day · Medium: 3 days · Low: 7 days target response</span>
      </div>
      <TextInput label="Subject" required maxLength={140} value={f.subject} placeholder="Short summary of the issue" onChange={(e) => setF({ ...f, subject: e.target.value })} error={errs.subject} />
      <TextArea label="Description" required rows={5} value={f.description} placeholder="What happened, where, and what you expected" onChange={(e) => setF({ ...f, description: e.target.value })} error={errs.description} />
      <div className="col gap4">
        {files.map((u) => <div key={u} className="row"><a className="file-chip" href={u} target="_blank" rel="noreferrer"><Icon name="file" size={15} />{u.split('/').pop()}</a><Button size="sm" variant="ghost" onClick={() => setFiles(files.filter((x) => x !== u))}>Remove</Button></div>)}
        {files.length < 5 && <FileDrop label="Reference files" hint="Screenshots, screen recordings or files · up to 5 files" onUploaded={(url) => url && setFiles([...files, url])} />}
      </div>
    </Modal>
  );
}

function TicketDrawer({ id, onClose, onChanged }: { id: number | null; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [d, setD] = useState<any>(null); const [err, setErr] = useState<string | null>(null);
  const [reply, setReply] = useState(''); const [busy, setBusy] = useState(false);
  const load = async () => { if (!id) return; try { setD(await get(`/tickets/${id}`)); setErr(null); } catch (e: any) { setErr(e.message); } };
  useEffect(() => { setD(null); setReply(''); load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  async function send() {
    if (!reply.trim()) return;
    setBusy(true);
    try { await post(`/tickets/${id}/reply`, { remark: reply }); setReply(''); await load(); onChanged(); toast.success('Reply sent'); }
    catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  }
  const t = d?.ticket;
  const atts: string[] = (() => { try { const a = JSON.parse(t?.attachment || '[]'); return Array.isArray(a) ? a : [t.attachment]; } catch { return t?.attachment ? [t.attachment] : []; } })();
  return (
    <Drawer open={!!id} onClose={onClose} title={t ? t.code : 'Ticket'}>
      {err ? <ErrorState message={err} onRetry={load} /> : !d ? <Loading /> : (
        <div className="col gap16" style={{ padding: 20 }}>
          <div>
            <div className="row wrap gap4"><Pill color={statusColor(t.status)}>{t.status}</Pill><Pill color={statusColor(t.priority)}>{t.priority}</Pill><Pill color="gray" dot={false}>{t.category}</Pill></div>
            <h3 style={{ fontSize: 17, marginTop: 10 }}>{t.subject}</h3>
            <div className="small muted">Raised by {t.raised_by_name} · {dateTime(t.created_at)}{t.assignee ? ` · Assigned to ${t.assignee}` : ''}</div>
          </div>
          <div className="banner gray" style={{ whiteSpace: 'pre-wrap' }}>{t.description}</div>
          {atts.length > 0 && <div className="row wrap">{atts.map((a) => <a key={a} className="file-chip" href={a} target="_blank" rel="noreferrer"><Icon name="file" size={15} />{a.split('/').pop()}</a>)}</div>}
          <div>
            <div className="strong mb8">Status history & replies</div>
            {!d.events.length ? <div className="muted small">No updates yet. The support team usually responds within the SLA for this priority.</div> : (
              <div className="timeline">
                {d.events.map((e: any) => (
                  <div key={e.id} className="tl-item">
                    <span className="tl-ico" style={e.by_side === 'company' ? { background: '#E6ECFF', color: '#1E3FBF' } : undefined}><Icon name={e.kind === 'reply' ? 'chat' : 'statusUpdate'} size={15} /></span>
                    <div>
                      <div className="row wrap gap4"><b>{e.by_name}</b>{e.by_side === 'platform' && <span className="small muted">Real eState Guru</span>}{e.kind === 'status' && e.status && <Pill color={statusColor(e.status)}>{e.status}</Pill>}</div>
                      {e.remark && <div style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>{e.remark}</div>}
                      <div className="small muted">{dateTime(e.created_at)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          {t.status === 'Closed' ? <Banner tone="gray">This ticket is closed. Raise a new ticket if the issue comes back.</Banner> : (
            <div className="col gap8">
              <TextArea label="Reply" value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Add details or answer the support team" />
              <Button variant="primary" icon="send" loading={busy} disabled={!reply.trim()} onClick={send}>Send reply</Button>
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}
void SelectInput;
