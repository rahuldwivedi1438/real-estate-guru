// Company Settings (PRD §6.12). Left sub-nav, one section at a time via ?tab=.
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Page } from '../../layouts/Shell';
import { ErrorState, Loading, PageHeader, SelectInput } from '../../components/ui';
import { Icon, type IconName } from '../../components/Icon';
import { get } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { SettingsCtx, type SettingsData } from './settings/common';
import { CompanyProfileSection, HierarchySection, RolesSection } from './settings/OrgSections';
import { AttendanceSection, LeaveSection, MasterSection, StatusSection } from './settings/PolicySections';
import { FinanceSection, LinksSection, NotificationSection, TemplatesSection } from './settings/CommsSections';
import { AuditSection, BackupSection, RecycleSection, SecuritySection, ThemeSection } from './settings/DataSections';

type Tab = { id: string; label: string; icon: IconName; el: () => React.ReactElement; show?: (base?: string) => boolean };
const TABS: Tab[] = [
  { id: 'company', label: 'Company profile', icon: 'building', el: () => <CompanyProfileSection /> },
  { id: 'roles', label: 'Roles & permissions', icon: 'shield', el: () => <RolesSection /> },
  { id: 'hierarchy', label: 'Users & hierarchy', icon: 'orgchart', el: () => <HierarchySection /> },
  { id: 'attendance', label: 'Attendance policy', icon: 'calendarCheck', el: () => <AttendanceSection /> },
  { id: 'leave', label: 'Leave policy', icon: 'calendar', el: () => <LeaveSection /> },
  { id: 'status', label: 'Status control', icon: 'statusUpdate', el: () => <StatusSection /> },
  { id: 'master', label: 'Master data', icon: 'filter', el: () => <MasterSection /> },
  { id: 'finance', label: 'Finance access', icon: 'wallet', el: () => <FinanceSection /> },
  { id: 'notifications', label: 'Notification control', icon: 'bell', el: () => <NotificationSection /> },
  { id: 'links', label: 'Company social links', icon: 'link', el: () => <LinksSection /> },
  { id: 'templates', label: 'Message templates', icon: 'chat', el: () => <TemplatesSection /> },
  { id: 'backup', label: 'Data export & backup', icon: 'download', el: () => <BackupSection /> },
  { id: 'theme', label: 'Theme · set by platform', icon: 'theme', el: () => <ThemeSection /> },
  { id: 'security', label: 'Security', icon: 'lock', el: () => <SecuritySection /> },
  { id: 'audit', label: 'Audit log', icon: 'activity', el: () => <AuditSection />, show: (b) => b === 'admin' || b === 'director' },
  { id: 'recycle', label: 'Recycle bin', icon: 'trash', el: () => <RecycleSection />, show: (b) => b === 'admin' },
];

export default function Settings() {
  const { user, can } = useAuth();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<SettingsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => { try { setData(await get('/settings')); setError(null); } catch (e: any) { setError(e.message); } }, []);
  useEffect(() => { reload(); }, [reload]);
  const tabs = TABS.filter((t) => !t.show || t.show(user?.base));
  const tab = tabs.find((t) => t.id === params.get('tab')) || tabs[0];
  const go = (id: string) => setParams({ tab: id });

  return (
    <Page>
      <PageHeader title="Settings" crumbs={[{ label: user?.company?.name || 'Company' }, { label: 'Settings' }, { label: tab.label }]} lede="Control who sees and does what; data scope follows the reporting line" />
      <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 240px) minmax(0, 1fr)', alignItems: 'start' }} data-settings-grid>
        <nav className="card tight hide-mobile" aria-label="Settings sections" style={{ position: 'sticky', top: 84, padding: 8 }}>
          {tabs.map((t) => (
            <button key={t.id} type="button" onClick={() => go(t.id)} className="nav-link" aria-current={t.id === tab.id ? 'page' : undefined}
              style={{ color: t.id === tab.id ? 'var(--primary-ink)' : 'var(--slate)', background: t.id === tab.id ? 'var(--primary-tint)' : undefined, fontWeight: t.id === tab.id ? 600 : 500, padding: '9px 10px', gap: 10 }}>
              <Icon name={t.icon} size={16} />{t.label}
            </button>
          ))}
          {can('subscription') && <Link to="/subscription" className="nav-link" style={{ color: 'var(--slate)', padding: '9px 10px', gap: 10 }}><Icon name="tag" size={16} />Subscription & billing</Link>}
        </nav>
        <div className="col gap16" style={{ minWidth: 0 }}>
          <div className="show-mobile-only" style={{ display: 'none' }}>
            <SelectInput label="Section" value={tab.id} onChange={(e) => go(e.target.value)} options={tabs.map((t) => ({ value: t.id, label: t.label }))} />
          </div>
          {error ? <ErrorState message={error} onRetry={reload} /> : !data ? <Loading /> : (
            <SettingsCtx.Provider value={{ data, setData, reload }}>
              <div key={tab.id}>{tab.el()}</div>
            </SettingsCtx.Provider>
          )}
        </div>
      </div>
      <style>{`@media (max-width: 860px){ [data-settings-grid]{ grid-template-columns: minmax(0,1fr) !important; } .show-mobile-only{ display:block !important; } }`}</style>
    </Page>
  );
}
