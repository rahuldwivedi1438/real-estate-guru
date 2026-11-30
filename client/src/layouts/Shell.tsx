// App shells: 248px indigo sidebar + top bar on web; night-gradient header + bottom tab bar on mobile.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Icon, type IconName } from '../components/Icon';
import { Logo } from '../components/Logo';
import { NotificationsDrawer, useUnread } from '../components/Notifications';
import { Avatar, Button, Menu, Modal, Pill, useToast } from '../components/ui';
import { get, post } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useDebounced } from '../lib/hooks';
import { useI18n } from '../lib/i18n';
import { num } from '../lib/format';
import { statusColor } from '../lib/meta';

type NavItem = { to: string; label: string; icon: IconName; show: boolean };

export function CompanyShell() {
  const { user, can, logout, setSession } = useAuth();
  const { t, lang, setLang } = useI18n();
  const nav = useNavigate();
  const toast = useToast();
  const [drawer, setDrawer] = useState(false);
  const [more, setMore] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const { unread, refresh } = useUnread();
  useEffect(() => { const fn = () => refresh(); window.addEventListener('reg:notifs', fn); return () => window.removeEventListener('reg:notifs', fn); }, [refresh]);
  if (!user) return null;
  const sub = user.subscription;

  const items: NavItem[] = ([
    { to: '/dashboard', label: 'Dashboard', icon: 'grid', show: can('dashboard') },
    { to: '/projects', label: 'Projects', icon: 'building', show: can('projects') },
    { to: '/leads', label: 'Leads', icon: 'target', show: can('leads') },
    { to: '/clients', label: 'Clients', icon: 'usercheck', show: can('clients') },
    { to: '/employees', label: 'Employees', icon: 'users', show: can('employees') },
    { to: '/attendance', label: 'Attendance', icon: 'calendarCheck', show: can('attendance') },
    { to: '/leave', label: 'Leave', icon: 'calendar', show: can('leave') },
    { to: '/expenses', label: 'Expenses', icon: 'receipt', show: can('expenses') },
    { to: '/requests', label: 'Requests', icon: 'inbox', show: can('requests') },
    { to: '/support', label: 'Support tickets', icon: 'help', show: can('tickets') },
    { to: '/settings', label: 'Settings', icon: 'settings', show: can('settings') },
  ] as NavItem[]).filter((i) => i.show && !(user.renewOnly && i.to !== '/settings'));

  async function exitImpersonation() {
    try { const r = await post('/auth/impersonate/exit'); setSession(r.token, r.user); nav(`/employees/${user!.id}`); toast.success('Back to your own account'); }
    catch (e: any) { toast.error(e.message); }
  }
  async function doLogout() { await logout(); nav('/login'); }

  const leadsPct = sub?.limits.leads ? Math.round((sub.usage.leads / sub.limits.leads) * 100) : 0;
  const mobileTabs: NavItem[] = ([
    { to: '/dashboard', label: 'Home', icon: 'home', show: true },
    { to: '/leads', label: 'Leads', icon: 'target', show: can('leads') },
    { to: '/clients', label: 'Clients', icon: 'usercheck', show: can('clients') },
    { to: '/attendance', label: 'Attendance', icon: 'calendarCheck', show: can('attendance') },
  ] as NavItem[]).filter((i) => i.show);

  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Main">
        <div className="brand"><Logo /></div>
        <div className="section-label">{user.baseLabel} · {user.company?.name}</div>
        {items.map((i) => (
          <NavLink key={i.to} to={i.to} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <Icon name={i.icon} /><span>{t(i.label)}</span>
          </NavLink>
        ))}
        <div className="bottom">
          {sub?.plan && can('subscription') && (
            <Link to="/subscription" className="plan-card">
              <div className="row between"><span style={{ color: '#fff', fontWeight: 700, fontSize: 13 }}>{sub.plan.name} plan</span>
                <span className="pc-days">{sub.state === 'active' ? `${sub.daysLeft} days left` : sub.state === 'grace' ? 'Grace period' : 'Expired'}</span></div>
              <div style={{ margin: '8px 0 4px' }}>Leads used {num(sub.usage.leads)} / {num(sub.limits.leads)}</div>
              <div className="pc-bar"><div style={{ width: `${Math.min(100, leadsPct)}%` }} /></div>
            </Link>
          )}
          <button type="button" className="nav-link" onClick={() => setConfirmOut(true)}><Icon name="logout" />{t('Log out')}</button>
        </div>
      </nav>

      <div className="main">
        {user.impersonator && (
          <div className="imp-banner" role="status">
            <Icon name="eye" size={16} /> Viewing as {user.name} ({user.baseLabel}) — every action is logged against you, {user.impersonator.name}
            <Button size="sm" onClick={exitImpersonation}>Exit view</Button>
          </div>
        )}
        {user.readOnly && (
          <div className="ro-banner" role="status">
            <Icon name="alert" size={16} />
            {user.renewOnly ? 'Your plan and grace period have ended. Renew to restore access.' : `Your plan expired. Read-only access until ${sub?.graceEnds ?? ''} — renew to keep working.`}
            <Button size="sm" to="/subscription">Renew now</Button>
          </div>
        )}
        <header className="topbar">
          <GlobalSearch portal="company" />
          <div className="grow" />
          <span className="co-chip hide-mobile"><Avatar name={user.company?.name} src={user.company?.logo} size={26} />{user.company?.name}</span>
          <div className="seg" role="group" aria-label="Language">
            <button type="button" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>EN</button>
            <button type="button" aria-pressed={lang === 'hi'} onClick={() => setLang('hi')}>हिं</button>
          </div>
          <button type="button" className="bell" aria-label={`Notifications, ${unread} unread`} onClick={() => setDrawer(true)}>
            <Icon name="bell" size={19} />{unread > 0 && <span className="count-badge">{unread > 99 ? '99+' : unread}</span>}
          </button>
          <UserMenu name={user.name} role={user.baseLabel || user.role} photo={user.photo} profileTo="/profile" onLogout={() => setConfirmOut(true)} />
        </header>
        <div className="mobile-top">
          <div className="col gap4">
            <Logo size={26} />
          </div>
          <div className="row">
            <button type="button" className="icon-btn lg" aria-label={`Notifications, ${unread} unread`} onClick={() => setDrawer(true)}>
              <Icon name="bell" size={19} />{unread > 0 && <span className="count-badge">{unread}</span>}
            </button>
            <Link to="/profile" aria-label="Profile"><Avatar name={user.name} src={user.photo} size={36} /></Link>
          </div>
        </div>
        <Outlet />
      </div>

      <nav className="bottom-nav" aria-label="Main">
        {mobileTabs.map((i) => (
          <NavLink key={i.to} to={i.to} className={({ isActive }) => (isActive ? 'active' : '')}>
            <span className="pillw"><Icon name={i.icon} size={22} /></span><span>{t(i.label)}</span>
          </NavLink>
        ))}
        <button type="button" onClick={() => setMore(true)}><span className="pillw"><Icon name="menu" size={22} /></span><span>{t('More')}</span></button>
      </nav>
      {can('leads', 'add') && !user.readOnly && <MobileFab />}

      <Modal open={more} onClose={() => setMore(false)} title={t('More')} size="sm">
        <div className="col gap4">
          {[...items, { to: '/notifications', label: 'Notifications', icon: 'bell' as IconName, show: true }, { to: '/profile', label: 'My profile', icon: 'users' as IconName, show: true }, ...(can('subscription') ? [{ to: '/subscription', label: 'Subscription', icon: 'tag' as IconName, show: true }] : [])]
            .map((i) => <Link key={i.to} to={i.to} className="nav-link" style={{ color: 'var(--ink)' }} onClick={() => setMore(false)}><Icon name={i.icon} />{t(i.label)}</Link>)}
          <button type="button" className="nav-link" style={{ color: '#B91C1C' }} onClick={() => { setMore(false); setConfirmOut(true); }}><Icon name="logout" />{t('Log out')}</button>
        </div>
      </Modal>
      <NotificationsDrawer open={drawer} onClose={() => { setDrawer(false); refresh(); }} fullPageLink="/notifications" />
      <LogoutDialog open={confirmOut} onClose={() => setConfirmOut(false)} onConfirm={doLogout} />
    </div>
  );
}

function MobileFab() {
  const loc = useLocation(); const nav = useNavigate();
  if (!loc.pathname.startsWith('/leads') && loc.pathname !== '/dashboard') return null;
  return <button type="button" className="fab" aria-label="Add lead" onClick={() => nav('/leads?add=1')}><Icon name="plus" size={24} /></button>;
}

export function PlatformShell() {
  const { user, can, logout } = useAuth();
  const nav = useNavigate();
  const [drawer, setDrawer] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const { unread, refresh } = useUnread();
  useEffect(() => { const fn = () => refresh(); window.addEventListener('reg:notifs', fn); return () => window.removeEventListener('reg:notifs', fn); }, [refresh]);
  if (!user) return null;
  const items: NavItem[] = ([
    { to: '/sa/dashboard', label: 'Dashboard', icon: 'grid', show: can('dashboard') },
    { to: '/sa/customers', label: 'Customers', icon: 'building', show: can('customers') },
    { to: '/sa/plans', label: 'Subscription plans', icon: 'tag', show: can('plans') },
    { to: '/sa/payments', label: 'Payments', icon: 'card', show: can('payments') },
    { to: '/sa/tickets', label: 'Issues & feedback', icon: 'help', show: can('tickets') },
    { to: '/sa/users', label: 'Platform users', icon: 'users', show: can('users') },
    { to: '/sa/settings', label: 'Settings', icon: 'settings', show: can('settings') },
  ] as NavItem[]).filter((i) => i.show);
  async function doLogout() { await logout(); nav('/sa/login'); }
  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Main">
        <div className="brand"><Logo /></div>
        <div className="section-label">{user.role}</div>
        {items.map((i) => (
          <NavLink key={i.to} to={i.to} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><Icon name={i.icon} /><span>{i.label}</span></NavLink>
        ))}
        <div className="bottom">
          <div className="plan-card"><div style={{ color: '#fff', fontWeight: 700, fontSize: 13 }}>Platform console</div>Real eState Guru team only</div>
          <button type="button" className="nav-link" onClick={() => setConfirmOut(true)}><Icon name="logout" />Log out</button>
        </div>
      </nav>
      <div className="main">
        <header className="topbar">
          <GlobalSearch portal="platform" />
          <div className="grow" />
          <button type="button" className="bell" aria-label={`Notifications, ${unread} unread`} onClick={() => setDrawer(true)}>
            <Icon name="bell" size={19} />{unread > 0 && <span className="count-badge">{unread}</span>}
          </button>
          <UserMenu name={user.name} role={user.role} photo={user.photo} profileTo="/sa/profile" onLogout={() => setConfirmOut(true)} />
        </header>
        <div className="mobile-top">
          <Logo size={26} />
          <div className="row">
            <Menu trigger={(o) => <button type="button" className="icon-btn lg" aria-label="Menu" onClick={o}><Icon name="menu" size={19} /></button>}>
              {(close) => <>{items.map((i) => <Link key={i.to} to={i.to} onClick={close}><Icon name={i.icon} size={16} />{i.label}</Link>)}
                <Link to="/sa/profile" onClick={close}><Icon name="users" size={16} />Profile</Link>
                <button type="button" onClick={() => { close(); setConfirmOut(true); }}><Icon name="logout" size={16} />Log out</button></>}
            </Menu>
            <button type="button" className="icon-btn lg" aria-label="Notifications" onClick={() => setDrawer(true)}><Icon name="bell" size={19} />{unread > 0 && <span className="count-badge">{unread}</span>}</button>
          </div>
        </div>
        <Outlet />
      </div>
      <NotificationsDrawer open={drawer} onClose={() => { setDrawer(false); refresh(); }} fullPageLink="/sa/notifications" />
      <LogoutDialog open={confirmOut} onClose={() => setConfirmOut(false)} onConfirm={doLogout} />
    </div>
  );
}

function UserMenu({ name, role, photo, profileTo, onLogout }: { name: string; role?: string; photo?: string | null; profileTo: string; onLogout: () => void }) {
  const nav = useNavigate();
  return (
    <Menu trigger={(open) => (
      <button type="button" className="me-btn" onClick={open} aria-haspopup="menu">
        <Avatar name={name} src={photo} size={36} />
        <div className="hide-mobile"><div style={{ fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap' }}>{name}</div><div style={{ fontSize: 12, color: 'var(--muted)' }}>{role}</div></div>
        <Icon name="chevronDown" size={15} style={{ color: 'var(--muted)' }} />
      </button>
    )}>
      {(close) => (<>
        <button type="button" onClick={() => { close(); nav(profileTo); }}><Icon name="users" size={16} />My profile</button>
        <button type="button" onClick={() => { close(); onLogout(); }} style={{ color: '#B91C1C' }}><Icon name="logout" size={16} />Log out</button>
      </>)}
    </Menu>
  );
}

function LogoutDialog({ open, onClose, onConfirm }: { open: boolean; onClose: () => void; onConfirm: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Log out?" size="sm"
      footer={<><Button onClick={onClose}>Stay logged in</Button><Button variant="danger" icon="logout" onClick={onConfirm}>Log out</Button></>}>
      <div className="slate">You will need a new OTP to log in again. Unsaved changes on this page will be lost.</div>
    </Modal>
  );
}

/** Top-bar search across records the user can see. */
function GlobalSearch({ portal }: { portal: 'company' | 'platform' }) {
  const { t } = useI18n();
  const [q, setQ] = useState(''); const [open, setOpen] = useState(false); const [res, setRes] = useState<any>(null);
  const dq = useDebounced(q, 250); const ref = useRef<HTMLDivElement>(null); const nav = useNavigate();
  useEffect(() => {
    if (dq.trim().length < 2) { setRes(null); return; }
    get(portal === 'company' ? '/meta/search' : '/meta/sa-search', { q: dq }).then(setRes).catch(() => setRes(null));
  }, [dq, portal]);
  useEffect(() => {
    const fn = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', fn); return () => document.removeEventListener('mousedown', fn);
  }, []);
  const groups: { title: string; rows: { to: string; title: string; sub?: string; status?: string }[] }[] = !res ? [] : portal === 'company' ? [
    { title: 'Leads', rows: res.leads.map((l: any) => ({ to: `/leads/${l.id}`, title: l.name || l.mobile, sub: l.mobile, status: l.status })) },
    { title: 'Clients', rows: res.clients.map((c: any) => ({ to: `/clients/${c.id}`, title: c.name, sub: c.unit_label, status: c.status })) },
    { title: 'Projects', rows: res.projects.map((p: any) => ({ to: `/projects/${p.id}`, title: p.name, sub: p.city, status: p.status })) },
    { title: 'Employees', rows: res.employees.map((e: any) => ({ to: `/employees/${e.id}`, title: e.name, sub: `${e.emp_code} · ${e.mobile}` })) },
  ] : [
    { title: 'Customers', rows: res.customers.map((c: any) => ({ to: `/sa/customers/${c.id}`, title: c.name, sub: c.city, status: c.status })) },
    { title: 'Tickets', rows: res.tickets.map((x: any) => ({ to: `/sa/tickets?open=${x.id}`, title: `${x.code} · ${x.subject}`, sub: x.company, status: x.status })) },
  ];
  const any = groups.some((g) => g.rows.length);
  const go = (to: string) => { setOpen(false); setQ(''); nav(to); };
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <label className="search" style={{ width: 360, maxWidth: '100%' }}>
        <Icon name="search" size={16} />
        <input type="search" value={q} placeholder={portal === 'company' ? t('Search leads, clients, projects…') : 'Search customers, tickets…'} aria-label="Search"
          onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { const first = groups.find((g) => g.rows.length)?.rows[0]; if (first) go(first.to); } if (e.key === 'Escape') setOpen(false); }} />
      </label>
      {open && q.trim().length >= 2 && res && (
        <div className="search-pop" role="listbox">
          {!any && <div className="muted" style={{ padding: 12 }}>No matches for “{q}”</div>}
          {groups.filter((g) => g.rows.length).map((g) => (
            <div key={g.title}>
              <div className="grp">{g.title}</div>
              {g.rows.map((r) => (
                <a key={r.to} href={r.to} onClick={(e) => { e.preventDefault(); go(r.to); }}>
                  <Avatar name={r.title} size={28} />
                  <span className="grow"><b style={{ display: 'block', fontSize: 14 }}>{r.title}</b>{r.sub && <span className="small muted">{r.sub}</span>}</span>
                  {r.status && <Pill color={statusColor(r.status)}>{r.status}</Pill>}
                </a>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Page({ children }: { children: ReactNode }) { return <main className="page">{children}</main>; }
