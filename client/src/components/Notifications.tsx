// Bell + drawer shared by both portals. Opening a notification marks it read and deep-links to the record.
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, post } from '../lib/api';
import { ago } from '../lib/format';
import { Icon, type IconName } from './Icon';
import { Button, Drawer, Empty, Loading, Segmented } from './ui';

export type Notif = { id: number; type: string; title: string; body: string; link: string; read: number; created_at: string };
const ICON: Record<string, IconName> = {
  lead_assigned: 'target', followup_due: 'clock', token_received: 'rupee', payment_due: 'wallet', payment_overdue: 'alert', payment_received: 'wallet',
  leave_request: 'calendar', leave_decision: 'calendar', expense_request: 'receipt', expense_decision: 'receipt', attendance_missing: 'usercheck',
  plan_expiry: 'tag', ticket_update: 'help', new_ticket: 'help', ticket_reply: 'chat', new_subscription: 'card', renewal: 'refresh', payment_failed: 'alert',
  request: 'inbox', request_decision: 'inbox', client_converted: 'users',
};

export function useUnread() {
  const [unread, setUnread] = useState(0);
  const refresh = useCallback(async () => { try { setUnread((await get('/notifications/count')).unread); } catch { /* ignore */ } }, []);
  useEffect(() => { refresh(); const t = setInterval(refresh, 60000); return () => clearInterval(t); }, [refresh]);
  return { unread, refresh };
}

export function NotificationList({ onNavigate, compact }: { onNavigate?: () => void; compact?: boolean }) {
  const nav = useNavigate();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [items, setItems] = useState<Notif[] | null>(null);
  const load = useCallback(async () => { setItems((await get('/notifications', { filter })).items); }, [filter]);
  useEffect(() => { load(); }, [load]);
  async function open(n: Notif) {
    if (!n.read) await post(`/notifications/${n.id}/read`);
    window.dispatchEvent(new Event('reg:notifs'));
    onNavigate?.();
    if (n.link) nav(n.link);
  }
  async function readAll() { await post('/notifications/read-all'); window.dispatchEvent(new Event('reg:notifs')); load(); }
  return (
    <div className="col" style={{ gap: 0 }}>
      <div className="row between" style={{ padding: compact ? '10px 20px' : '0 0 12px' }}>
        <Segmented value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'unread', label: 'Unread' }]} label="Filter" />
        <Button variant="ghost" size="sm" onClick={readAll}>Mark all as read</Button>
      </div>
      {!items ? <Loading /> : !items.length ? <Empty icon="bell" title={filter === 'unread' ? 'You are all caught up' : 'No notifications yet'} /> : (
        <div className="list">
          {items.map((n) => (
            <button key={n.id} type="button" onClick={() => open(n)} className="list-item"
              style={{ padding: compact ? '12px 20px' : '12px 4px', background: n.read ? 'transparent' : 'var(--primary-tint)', border: 'none', borderBottom: '1px solid #EEF2F6', cursor: 'pointer', textAlign: 'left', width: '100%', alignItems: 'flex-start' }}>
              <span className="kpi-icon" style={{ width: 34, height: 34, borderRadius: 10, background: '#fff', color: 'var(--primary-ink)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--border)', flexShrink: 0 }}>
                <Icon name={ICON[n.type] || 'bell'} size={16} />
              </span>
              <span className="grow">
                <span className="row between" style={{ gap: 8 }}><b style={{ fontSize: 14 }}>{n.title}</b><span className="small muted nowrap">{ago(n.created_at)}</span></span>
                {n.body && <span className="small slate" style={{ display: 'block', marginTop: 2 }}>{n.body}</span>}
              </span>
              {!n.read && <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--primary)', marginTop: 6, flexShrink: 0 }} aria-label="Unread" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function NotificationsDrawer({ open, onClose, fullPageLink }: { open: boolean; onClose: () => void; fullPageLink: string }) {
  const nav = useNavigate();
  return (
    <Drawer open={open} onClose={onClose} title="Notifications"
      actions={<Button variant="ghost" size="sm" onClick={() => { onClose(); nav(fullPageLink); }}>View all</Button>}>
      <NotificationList compact onNavigate={onClose} />
    </Drawer>
  );
}
