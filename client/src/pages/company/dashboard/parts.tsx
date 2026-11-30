// Building blocks shared by the dashboard views.
import { Link } from 'react-router-dom';
import { Avatar, Button, Card, Empty, Pill, Segmented, SelectInput, TextInput } from '../../../components/ui';
import { inrShort, num } from '../../../lib/format';
import { statusColor } from '../../../lib/meta';

export type Filters = { range: string; from: string; to: string; project: string; member: string; expenseType: string };
export const RANGES = [
  { value: 'today', label: 'Today' }, { value: 'week', label: 'This week' }, { value: 'lastmonth', label: 'Last month' },
  { value: 'year', label: 'This year' }, { value: 'custom', label: 'Custom' },
];

export function FilterBar({ f, setF, projects, members, showMember, showProject = true }: {
  f: Filters; setF: (p: Partial<Filters>) => void; projects: { id: number; name: string }[]; members: { id: number; name: string; base: string }[]; showMember: boolean; showProject?: boolean;
}) {
  return (
    <div className="toolbar">
      <Segmented value={f.range} onChange={(v) => setF({ range: v })} options={RANGES} label="Date range" />
      {f.range === 'custom' && <>
        <TextInput aria-label="From" type="date" value={f.from} max={f.to || undefined} onChange={(e) => setF({ from: e.target.value })} />
        <TextInput aria-label="To" type="date" value={f.to} min={f.from || undefined} onChange={(e) => setF({ to: e.target.value })} />
      </>}
      {showProject && <SelectInput aria-label="Project" value={f.project} onChange={(e) => setF({ project: e.target.value })} placeholder="All projects" options={projects.map((p) => ({ value: String(p.id), label: p.name }))} />}
      {showMember && members.length > 0 && (
        <SelectInput aria-label="Team or employee" value={f.member} onChange={(e) => setF({ member: e.target.value })} placeholder="All teams"
          options={members.map((m) => ({ value: String(m.id), label: `${m.name}${m.base === 'manager' ? ' · team' : m.base === 'tl' ? ' · TL team' : ''}` }))} />
      )}
    </div>
  );
}

export function TopList({ title, rows, unit, empty = 'No data for this period' }: { title: string; rows: { id: number; name: string; n: number; v?: number }[]; unit: string; empty?: string }) {
  return (
    <Card title={title}>
      {!rows.length ? <Empty icon="target" title={empty} /> : (
        <div className="list">
          {rows.map((r, i) => (
            <div key={r.id} className="list-item">
              <span className="rank">{i + 1}</span><Avatar name={r.name} size={32} />
              <span className="grow strong">{r.name}</span>
              <span className="num"><b>{num(r.n)}</b> <span className="small muted">{unit}{r.n === 1 ? '' : 's'}</span>{r.v ? <div className="small muted right">{inrShort(r.v)}</div> : null}</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export type Approval = { kind: string; id: number; from: string; details: string; approver?: string; link: string };
export function ApprovalsCard({ title = 'Pending approvals', items, showApprover = true }: { title?: string; items: Approval[]; showApprover?: boolean }) {
  return (
    <Card title={title} sub={items.length ? `${items.length} waiting` : undefined}>
      {!items.length ? <Empty icon="checkCircle" title="Nothing waiting for approval" /> : (
        <div className="table-wrap inner">
          <table className="tbl">
            <thead><tr><th>Request</th><th>From</th><th>Details</th>{showApprover && <th>Approver</th>}<th><span className="sr-only">Action</span></th></tr></thead>
            <tbody>{items.slice(0, 12).map((a) => (
              <tr key={`${a.kind}-${a.id}`}>
                <td><Pill color={a.kind === 'Leave' ? 'purple' : a.kind === 'Expense' ? 'amber' : 'blue'}>{a.kind}</Pill></td>
                <td className="nowrap"><span className="person"><Avatar name={a.from} size={26} />{a.from}</span></td>
                <td className="small">{a.details}</td>
                {showApprover && <td className="small slate">{a.approver || '—'}</td>}
                <td><Button size="sm" to={a.link}>Review</Button></td>
              </tr>
            ))}</tbody>
          </table>
          {items.length > 12 && <div className="small muted" style={{ padding: '10px 20px' }}>+ {items.length - 12} more in Leave, Expenses and Requests</div>}
        </div>
      )}
    </Card>
  );
}

export function AttendancePill({ state }: { state: string }) {
  const color = state === 'Late' ? 'amber' : state === 'Not marked' ? 'gray' : state === 'Not required' ? 'gray' : statusColor(state);
  return <Pill color={color}>{state}</Pill>;
}

export const SeeAll = ({ to, label = 'View all' }: { to: string; label?: string }) => <Link to={to} className="btn btn-ghost btn-sm">{label}</Link>;
