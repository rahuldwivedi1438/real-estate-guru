// Lead details (design: ad-lead-detail, m-lead-detail): contact, requirement & ownership, activity timeline, immutable status history.
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Icon, type IconName } from '../../components/Icon';
import {
  Avatar, Banner, Button, Card, ConfirmDialog, Empty, ErrorState, IconButton, KV, Loading, PageHeader, Pill, Tabs, useToast,
} from '../../components/ui';
import { Page } from '../../layouts/Shell';
import { del } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { ago, budget, date, dateTime, followUp, isOverdue, telHref, waHref } from '../../lib/format';
import { useFetch } from '../../lib/hooks';
import { statusColor, useMeta } from '../../lib/meta';
import { AssignModal, FollowupModal, LogActivityModal } from './leads/ActionModals';
import { LeadFormModal } from './leads/LeadFormModal';
import { ShareModal } from './leads/ShareModal';
import { StatusModal } from './leads/StatusModal';
import type { Lead } from './leads/shared';
import './leads/leads.css';

type Hist = { id: number; from_status: string | null; to_status: string; sub_status: string | null; reason: string; proof: string | null; by_name: string; impersonator_name: string | null; created_at: string };
type Act = { id: number; type: string; text: string; by_name: string; created_at: string };
type Detail = {
  lead: Lead; history: Hist[]; activities: Act[]; client: { id: number; status: string } | null; createdBy: string | null;
  ownership: { assignee: { id: number; name: string } | null; tl: { id: number; name: string; role: string } | null; manager: { id: number; name: string } | null } | null;
  canEditWhatsapp: boolean;
};
const ACT_ICON: Record<string, IconName> = { create: 'plus', call: 'phone', note: 'edit', visit: 'pin', share: 'share', assign: 'assign', followup: 'clock', status: 'statusUpdate', whatsapp: 'whatsapp', email: 'mail', token: 'rupee' };
const ACT_TITLE: Record<string, string> = { create: 'Lead created', call: 'Call', note: 'Note', visit: 'Site visit', share: 'Shared', assign: 'Assignment', followup: 'Follow-up', status: 'Status change', whatsapp: 'WhatsApp', email: 'Email', token: 'Token received' };

export default function LeadDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { can } = useAuth();
  const { meta } = useMeta();
  const { data, error, loading, reload } = useFetch<Detail>(`/leads/${id}`);
  const [tab, setTab] = useState<'activity' | 'history' | 'notes' | 'shares'>('activity');
  const [modal, setModal] = useState<null | 'edit' | 'status' | 'token' | 'share' | 'follow' | 'call' | 'note' | 'assign' | 'delete'>(null);

  if (error) return <Page><ErrorState message={error} onRetry={reload} /></Page>;
  if (!data) return <Page>{loading && <Loading />}</Page>;
  const { lead: l, history, activities, client, ownership } = data;
  const canEdit = can('leads', 'edit');
  const closed = (meta?.settings.leadStatuses || []).find((s) => s.name === l.status)?.closes;
  const visible = activities.filter((a) => (tab === 'notes' ? a.type === 'note' : tab === 'shares' ? a.type === 'share' : true));
  const done = () => reload();

  return (
    <Page>
      <PageHeader title="Lead details" crumbs={[{ label: 'Leads', to: '/leads' }, { label: l.name || l.mobile }]} />

      {client && <Banner tone="ok" icon="usercheck" action={can('clients') ? <Button size="sm" to={`/clients/${client.id}`}>Open client</Button> : undefined}>Token received — this lead is now a client ({client.status}). Payments and booking are managed on the client page.</Banner>}

      <Card>
        <div className="lead-hero">
          <Avatar name={l.name || l.mobile} size={56} />
          <div className="col gap4" style={{ minWidth: 0 }}>
            <div className="lh-name">{l.name || 'Unnamed lead'}</div>
            <div className="row wrap gap4">
              <Pill color={statusColor(l.status, meta?.settings)}>{l.status}</Pill>
              <Pill color={statusColor(l.priority)}>{l.priority}</Pill>
              {l.source && <Pill color="gray" dot={false}>{l.source}</Pill>}
              {l.sub_status && <Pill color="gray" dot={false}>{l.sub_status}</Pill>}
            </div>
            <div className="small muted">{l.code} · created {date(l.created_at)}{data.createdBy ? ` by ${data.createdBy}` : ''}</div>
          </div>
          <div className="hero-actions">
            <a className="btn btn-secondary" href={telHref(l.mobile)}><Icon name="phone" size={16} />Call</a>
            <a className="btn btn-whatsapp" href={waHref(l.whatsapp || l.mobile)} target="_blank" rel="noreferrer"><Icon name="whatsapp" size={16} />WhatsApp</a>
            {can('leads', 'share') && <Button icon="share" onClick={() => setModal('share')}>Share</Button>}
            {canEdit && <Button variant="primary" icon="statusUpdate" onClick={() => setModal('status')}>Update status</Button>}
            {canEdit && !client && <Button variant="success" icon="rupee" onClick={() => setModal('token')}>Mark token received</Button>}
          </div>
        </div>
      </Card>

      <div className="grid g12" style={{ alignItems: 'start' }}>
        <div className="col gap16">
          <Card title="Contact" actions={canEdit ? <IconButton icon="edit" label="Edit lead" onClick={() => setModal('edit')} /> : undefined}>
            <KV items={[
              ['Mobile', <a key="m" href={telHref(l.mobile)}>{l.mobile}</a>],
              ['WhatsApp', <span key="w">{l.whatsapp || l.mobile}{data.canEditWhatsapp && canEdit && <> · <button type="button" className="btn btn-ghost btn-sm" style={{ padding: 0, minHeight: 0 }} onClick={() => setModal('edit')}>edit</button></>}</span>],
              ['Alternate', l.alt_mobile || '—'], ['Email', l.email ? <a key="e" href={`mailto:${l.email}`}>{l.email}</a> : '—'],
              ['City', l.city || '—'], ['Address', l.address || '—'], ['Purpose', l.purpose || '—'],
              ['Consent', l.consent ? 'Given' : 'Opted out'],
            ]} />
          </Card>
          <Card title="Requirement & ownership" actions={can('leads', 'assign') && ownership ? <Button size="sm" icon="swap" onClick={() => setModal('assign')}>{ownership.assignee ? 'Reassign' : 'Assign'}</Button> : undefined}>
            <KV items={[
              ['Interested projects', l.projects.length ? l.projects.map((p, i) => <span key={p}>{i > 0 && ', '}<Link to={`/projects/${l.project_ids[i]}`}>{p}</Link></span>) : '—'],
              ['Unit type', l.unit_type || '—'], ['Budget', budget(l.budget_min, l.budget_max)], ['Preferred location', l.location_pref || '—'],
              ['Buying timeline', l.timeline || '—'], ['Campaign', l.campaign || '—'],
              ...(ownership ? [
                ['Manager / TL', [ownership.manager?.name, ownership.tl?.name].filter(Boolean).join(' / ') || '—'] as [string, string],
                ['Assignee', ownership.assignee?.name || <span key="u" className="muted">Unassigned</span>] as [string, React.ReactNode],
              ] : []),
              ['Next follow-up', l.next_followup ? <span key="f" className={isOverdue(l.next_followup) ? 'fu-overdue' : ''}>{followUp(l.next_followup)}</span> : closed ? 'Closed' : '—'],
              ['Site visit', l.site_visit_status ? `${l.site_visit_status}${l.site_visit_at ? ` · ${dateTime(l.site_visit_at)}` : ''}` : 'Not visited'],
              ['Last activity', l.last_activity ? ago(l.last_activity) : '—'],
            ]} />
            {canEdit && (
              <div className="row wrap mt16">
                {!closed && <Button size="sm" icon="clock" onClick={() => setModal('follow')}>Schedule follow-up</Button>}
                <Button size="sm" icon="phone" onClick={() => setModal('call')}>Log call / visit</Button>
                <Button size="sm" icon="edit" onClick={() => setModal('note')}>Add note</Button>
              </div>
            )}
          </Card>
          {can('leads', 'delete') && <Button variant="danger-outline" size="sm" icon="trash" onClick={() => setModal('delete')} className="no-print" >Delete lead</Button>}
        </div>

        <div className="col gap16">
          <Card>
            <Tabs value={tab} onChange={setTab} options={[
              { value: 'activity', label: `Activity (${activities.length})` }, { value: 'history', label: `Status history (${history.length})` },
              { value: 'notes', label: 'Notes' }, { value: 'shares', label: 'Shares' },
            ]} />
            <div style={{ paddingTop: 16 }}>
              {tab === 'history' ? <HistoryTable history={history} /> : !visible.length ? <Empty icon="activity" title={tab === 'notes' ? 'No notes yet' : tab === 'shares' ? 'Nothing shared yet' : 'No activity yet'} /> : (
                <div className="timeline">
                  {visible.map((a) => (
                    <div key={a.id} className="tl-item">
                      <span className="tl-ico" style={a.type === 'token' ? { background: '#DCFCE7', color: '#166534' } : a.type === 'share' ? { background: '#E7F8EE', color: 'var(--wa)' } : undefined}><Icon name={ACT_ICON[a.type] || 'activity'} size={15} /></span>
                      <div>
                        <div className="strong">{ACT_TITLE[a.type] || a.type}</div>
                        <div className="slate" style={{ whiteSpace: 'pre-wrap' }}>{a.text}</div>
                        <div className="small muted">{dateTime(a.created_at)}{a.by_name ? ` · ${a.by_name}` : ''}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>
          {tab !== 'history' && (
            <Card title="Status change history" sub="Permanent · cannot be edited"><HistoryTable history={history.slice(0, 5)} /></Card>
          )}
        </div>
      </div>

      {modal === 'edit' && <LeadFormModal open onClose={() => setModal(null)} lead={l} onSaved={done} />}
      {(modal === 'status' || modal === 'token') && <StatusModal open onClose={() => setModal(null)} lead={l} initialStatus={modal === 'token' ? 'Token received' : undefined}
        onDone={({ clientId }) => { done(); if (clientId) toast.success('Lead converted to client'); }} />}
      {modal === 'share' && <ShareModal open onClose={() => setModal(null)} leadId={l.id} onShared={done} />}
      {modal === 'follow' && <FollowupModal open onClose={() => setModal(null)} leadId={l.id} onDone={done} />}
      {(modal === 'call' || modal === 'note') && <LogActivityModal open onClose={() => setModal(null)} leadId={l.id} initialType={modal} onDone={done} />}
      <AssignModal open={modal === 'assign'} onClose={() => setModal(null)} ids={[l.id]} current={ownership?.assignee?.id} onDone={done} />
      <ConfirmDialog open={modal === 'delete'} onClose={() => setModal(null)} danger title="Delete this lead?" confirmLabel="Delete"
        message="It moves to the Recycle Bin for 30 days and can be restored by Admin."
        onConfirm={async () => { await del(`/leads/${l.id}`); toast.success('Lead deleted'); nav('/leads'); }} />
    </Page>
  );
}

function HistoryTable({ history }: { history: Hist[] }) {
  if (!history.length) return <Empty icon="statusUpdate" title="No status changes yet" />;
  return (
    <div className="table-wrap" style={{ boxShadow: 'none' }}>
      <table className="tbl">
        <thead><tr><th>From</th><th>To</th><th>Updated by</th><th>When</th><th>Reason</th><th>Proof</th></tr></thead>
        <tbody>
          {history.map((x) => (
            <tr key={x.id}>
              <td className="nowrap">{x.from_status || '—'}</td>
              <td className="nowrap"><b>{x.to_status}</b>{x.sub_status && <div className="cell-sub">{x.sub_status}</div>}</td>
              <td className="nowrap">{x.by_name}{x.impersonator_name && <div className="cell-sub">via {x.impersonator_name}</div>}</td>
              <td className="nowrap">{dateTime(x.created_at)}</td>
              <td style={{ minWidth: 180 }}>{x.reason}</td>
              <td>{x.proof ? <a href={x.proof} target="_blank" rel="noreferrer" className="row gap4"><Icon name="file" size={14} />{x.proof.split('/').pop()}</a> : <span className="muted">—</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
