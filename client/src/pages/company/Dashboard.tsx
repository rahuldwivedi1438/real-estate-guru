// Company dashboard (PRD §6.1) — adapts to the role: Admin/Director tabs, Manager/TL team view,
// Executive personal view, Reception/HR front desk. Filters live in the URL so views are shareable.
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Page } from '../../layouts/Shell';
import { Banner, Button, ErrorState, Loading, PageHeader, Segmented, useToast } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { useFetch } from '../../lib/hooks';
import { useMeta } from '../../lib/meta';
import { download } from '../../lib/api';
import { FilterBar, type Filters } from './dashboard/parts';
import {
  BusinessView, EmployeeView, FinanceView, HrView, PersonalView, TeamView,
  type BusinessData, type EmployeeData, type FinanceData, type HrData, type PersonalData, type TeamData,
} from './dashboard/views';

type Config = { tabs: string[]; defaultTab: string; members: { id: number; name: string; base: string }[]; scopeNote: string | null };
const LABEL: Record<string, string> = { business: 'Business', finance: 'Finance', employee: 'Employee', team: 'My team', personal: 'Me', hr: 'Front desk' };

export default function Dashboard() {
  const { user, can } = useAuth();
  const cfg = useFetch<Config>('/dashboard/config');
  if (cfg.error) return <Page><ErrorState message={cfg.error} onRetry={cfg.reload} /></Page>;
  if (!cfg.data || !user) return <Page><Loading /></Page>;
  return <DashboardInner cfg={cfg.data} name={user.name} base={user.base || 'admin'} company={user.company?.name || ''} canAddLead={can('leads', 'add') && !user.readOnly} canMark={can('attendance', 'add') && !user.readOnly} />;
}

function DashboardInner({ cfg, name, base, company, canAddLead, canMark }: { cfg: Config; name: string; base: string; company: string; canAddLead: boolean; canMark: boolean }) {
  const { meta } = useMeta();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const tab = cfg.tabs.includes(sp.get('tab') || '') ? sp.get('tab')! : cfg.defaultTab;
  const f: Filters = { range: sp.get('range') || 'week', from: sp.get('from') || '', to: sp.get('to') || '', project: sp.get('project') || '', member: sp.get('member') || '', expenseType: sp.get('expenseType') || '' };
  const setF = (p: Partial<Filters> & { tab?: string }) => {
    const n = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(p)) { if (v) n.set(k, v); else n.delete(k); }
    setSp(n, { replace: true });
  };
  const customIncomplete = f.range === 'custom' && (!f.from || !f.to);
  const query = { range: customIncomplete ? 'week' : f.range, from: f.from, to: f.to, project: f.project, member: f.member, expenseType: f.expenseType };
  const { data, error, loading, reload } = useFetch<any>(`/dashboard/${tab}`, tab === 'personal' || tab === 'hr' ? {} : query);
  const [busy, setBusy] = useState(false);

  async function exportCsv() {
    setBusy(true);
    try { await download(`/dashboard/export/${tab}`, query, `dashboard-${tab}.csv`); toast.success('Dashboard exported'); } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  }

  const first = name.split(' ')[0];
  const hour = new Date().getHours(); const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const period = (data?.range?.label || 'This week').toLowerCase();
  const head = base === 'executive' ? { title: 'My dashboard', lede: `${name} · Sales Executive — only your assigned leads and clients` }
    : base === 'hr' ? { title: 'Front desk dashboard', lede: `${name} · Reception / HR — modules granted by Admin` }
      : base === 'manager' || base === 'tl' ? { title: 'My team dashboard', lede: `${name} · ${base === 'tl' ? 'Team Leader' : 'Manager'} — you see your own records and everyone below you` }
        : { title: 'Dashboard', lede: `${greet}, ${first} — here is how ${company} is doing ${period === 'today' ? 'today' : period}` };
  const showFilters = !['personal', 'hr'].includes(tab);

  return (
    <Page>
      <PageHeader title={head.title} lede={head.lede} actions={<>
        {canAddLead && <Button variant="primary" icon="plus" to="/leads?add=1">Add lead</Button>}
        {(base === 'manager' || base === 'tl' || base === 'executive') && canMark && <Button icon="calendarCheck" to="/attendance">Mark my attendance</Button>}
        {base === 'hr' && <><Button icon="receipt" to="/expenses?add=1">Add expense</Button><Button icon="inbox" to="/requests?add=1">Raise request</Button></>}
        {showFilters && <Button icon="download" loading={busy} onClick={exportCsv}>Export</Button>}
      </>} />
      {cfg.scopeNote && <Banner tone="violet">{cfg.scopeNote} You can assign and reassign leads only within this tree.</Banner>}
      {(cfg.tabs.length > 1 || showFilters) && (
        <div className="row wrap between gap12">
          {cfg.tabs.length > 1 && <Segmented value={tab} onChange={(v) => setF({ tab: v })} options={cfg.tabs.map((t) => ({ value: t, label: LABEL[t] || t }))} label="Dashboard" />}
          {showFilters && <FilterBar f={f} setF={setF} projects={meta?.projects || []} members={cfg.members} showMember={tab !== 'finance' || base !== 'executive'} />}
        </div>
      )}
      {customIncomplete && <div className="small muted">Pick both dates to apply the custom range — showing this week meanwhile.</div>}
      {error ? <ErrorState message={error} onRetry={reload} /> : !data ? <Loading /> : (
        <div className="col gap20" style={{ opacity: loading ? 0.6 : 1, transition: 'opacity .15s' }}>
          {tab === 'business' && <BusinessView d={data as BusinessData} f={f} setF={setF} />}
          {tab === 'finance' && <FinanceView d={data as FinanceData} company={company} />}
          {tab === 'employee' && <EmployeeView d={data as EmployeeData} />}
          {tab === 'team' && <TeamView d={data as TeamData} isManager={base === 'manager'} />}
          {tab === 'personal' && <PersonalView d={data as PersonalData} name={name} />}
          {tab === 'hr' && <HrView d={data as HrData} me={name} onReload={reload} canMark={canMark} />}
        </div>
      )}
    </Page>
  );
}
