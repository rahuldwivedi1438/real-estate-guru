// Issues & feedback (PRD §5.6): tenant tickets; every status change needs a remark and notifies the raiser.
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Page } from '../../layouts/Shell';
import { Button, Chip, Empty, ErrorState, Loading, PageHeader, Pagination, Pill, SearchInput } from '../../components/ui';
import { useDebounced, useFetch } from '../../lib/hooks';
import { get } from '../../lib/api';
import { ago } from '../../lib/format';
import { statusColor } from '../../lib/meta';
import { TicketStatusModal, useSaCan } from './components';

export default function SaTickets() {
  const can = useSaCan();
  const [sp, setSp] = useSearchParams();
  const [status, setStatus] = useState(sp.get('status') || '');
  const [q, setQ] = useState(''); const dq = useDebounced(q);
  const [category, setCategory] = useState(''); const [priority, setPriority] = useState(''); const [company, setCompany] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(sp.get('open') ? Number(sp.get('open')) : null);
  const [companies, setCompanies] = useState<any[]>([]);
  useEffect(() => { get('/meta/platform').then((m) => setCompanies(m.companies)).catch(() => {}); }, []);
  useEffect(() => setPage(1), [status, dq, category, priority, company]);
  const { data, error, loading, reload } = useFetch<any>('/sa/tickets', { status, q: dq, category, priority, company, page });
  const statuses: string[] = (data?.statuses || []).map((s: any) => s.name);

  function close() { setOpen(null); if (sp.get('open')) { sp.delete('open'); setSp(sp, { replace: true }); } }

  return (
    <Page>
      <PageHeader title="Issues &" accent="feedback" lede="Tickets raised by customer users; every status change needs a remark and notifies the raiser" />
      <div className="row wrap">
        <Chip active={!status} onClick={() => setStatus('')} count={data?.counts?.All}>All</Chip>
        {statuses.map((s) => <Chip key={s} active={status === s} onClick={() => setStatus(s)} count={data?.counts?.[s] || 0}>{s}</Chip>)}
      </div>
      <div className="sa-filters">
        <SearchInput value={q} onChange={setQ} placeholder="Search ticket ID, subject, customer" style={{ width: 300, maxWidth: '100%' }} />
        <select className="select" aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Category: All</option>{['Bug', 'Feature request', 'Billing', 'Account', 'Other'].map((s) => <option key={s}>{s}</option>)}
        </select>
        <select className="select" aria-label="Priority" value={priority} onChange={(e) => setPriority(e.target.value)}>
          <option value="">Priority: All</option>{['Critical', 'High', 'Medium', 'Low'].map((s) => <option key={s}>{s}</option>)}
        </select>
        <select className="select" aria-label="Customer" value={company} onChange={(e) => setCompany(e.target.value)}>
          <option value="">Customer: All</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      {error ? <ErrorState message={error} onRetry={reload} /> : !data ? <Loading /> : (
        <div className="table-wrap" style={{ opacity: loading ? 0.6 : 1 }}>
          {!data.items.length ? <Empty icon="help" title="No tickets here">Nothing matches these filters.</Empty> : <>
            <table className="tbl">
              <thead><tr><th>Ticket</th><th>Customer</th><th>Raised by</th><th>Subject</th><th>Category</th><th>Priority</th><th>Status</th><th>Assignee</th><th>Created</th><th /></tr></thead>
              <tbody>{data.items.map((t: any) => (
                <tr key={t.id}>
                  <td className="strong nowrap">{t.code}{t.slaBreached && <div><Pill color="red">SLA</Pill></div>}</td>
                  <td>{t.company_id ? <Link to={`/sa/customers/${t.company_id}`}>{t.company}</Link> : '—'}</td>
                  <td>{t.raised_by_name}{t.raised_role && <div className="cell-sub">{t.raised_role}</div>}</td>
                  <td style={{ minWidth: 200 }}>{t.subject}</td>
                  <td>{t.category}</td>
                  <td><Pill color={statusColor(t.priority)}>{t.priority}</Pill></td>
                  <td><Pill color={statusColor(t.status)}>{t.status}</Pill></td>
                  <td className="nowrap">{t.assignee || <span className="muted">Unassigned</span>}</td>
                  <td className="nowrap">{ago(t.created_at)}</td>
                  <td><Button size="sm" variant={can('tickets', 'edit') ? 'secondary' : 'ghost'} onClick={() => setOpen(t.id)}>{can('tickets', 'edit') ? 'Update status' : 'View'}</Button></td>
                </tr>
              ))}</tbody>
            </table>
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </>}
        </div>
      )}
      <TicketStatusModal ticketId={open} onClose={close} onSaved={reload} />
    </Page>
  );
}
