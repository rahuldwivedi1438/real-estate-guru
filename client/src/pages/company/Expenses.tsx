// Expenses (PRD §6.8): add / draft / submit with proof rules, map to lead/client or office, approvals, reimbursement, reports.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Page } from '../../layouts/Shell';
import {
  Banner, Button, Card, Chip, Empty, ErrorState, FileDrop, IconButton, Kpi, Loading, Modal, PageHeader, Pagination, Person, Pill,
  SearchInput, Segmented, SelectInput, TextArea, TextInput, useToast,
} from '../../components/ui';
import { HBars } from '../../components/charts';
import { del, download, get, post, put } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useDebounced, useFetch } from '../../lib/hooks';
import { useMeta, statusColor } from '../../lib/meta';
import { inr, plural, shortDate, todayStr } from '../../lib/format';
import { DecisionDialog, LeadClientPicker } from './people/shared';

const STATUSES = ['Submitted', 'Approved', 'Reimbursed', 'Rejected', 'Draft'];

export default function Expenses() {
  const { user, can } = useAuth(); const { meta } = useMeta(); const toast = useToast();
  const [params, setParams] = useSearchParams();
  const tabs = [{ value: 'mine', label: 'My expenses' }, ...(can('expenses', 'approve') && user?.base !== 'admin' ? [{ value: 'team', label: 'Team approvals' }] : []), ...(user?.base !== 'executive' ? [{ value: 'all', label: ['admin', 'director'].includes(user?.base || '') ? 'All expenses' : 'Team expenses' }] : [])];
  const [tab, setTab] = useState(params.get('tab') || (tabs.find((t) => t.value === 'all') ? 'all' : 'mine'));
  const [status, setStatus] = useState(params.get('tab') === 'team' ? 'Submitted' : '');
  const [q, setQ] = useState(''); const dq = useDebounced(q);
  const [category, setCategory] = useState(''); const [uid, setUid] = useState(''); const [mapped, setMapped] = useState(''); const [project, setProject] = useState('');
  const [range, setRange] = useState('month'); const [page, setPage] = useState(1);
  const r = rangeOf(range);
  const query = { tab, status, q: dq, category, user_id: uid, mapped, project_id: project, from: r.from, to: r.to, page };
  const { data, error, loading, reload } = useFetch<any>('/expenses', query);
  const [form, setForm] = useState<any>(null);
  const [decide, setDecide] = useState<{ e: any; status: 'Approved' | 'Rejected' } | null>(null);
  const [view, setView] = useState<any>(null);
  useEffect(() => { if (params.get('add')) { setForm({}); params.delete('add'); setParams(params, { replace: true }); } }, [params, setParams]);
  const s = data?.summary;

  async function reimburse(e: any) { try { await post(`/expenses/${e.id}/reimburse`); toast.success('Marked reimbursed'); reload(); } catch (err: any) { toast.error(err.message); } }
  async function remove(e: any) { try { await del(`/expenses/${e.id}`); toast.success('Expense deleted'); reload(); } catch (err: any) { toast.error(err.message); } }
  const mappedTxt = (e: any) => (e.mapped_type === 'office' ? 'Office' : e.client_name ? `Client · ${e.client_name}` : e.lead_name ? `Lead · ${e.lead_name}` : '—');

  return (
    <Page>
      <PageHeader title="Expenses" crumbs={[{ label: user?.company?.name || 'Company' }, { label: 'Expenses' }]} lede="Every user can add expenses; approval by reporting manager or above"
        actions={<>
          <Button icon="export" onClick={() => download('/expenses/export', query, 'expenses.csv').catch((e) => toast.error(e.message))}>Export</Button>
          {can('expenses', 'add') && <Button variant="primary" icon="plus" onClick={() => setForm({})} disabled={user?.readOnly}>Add expense</Button>}
        </>} />

      <div className="grid g4">
        <Kpi label="This month" value={s ? <span className="nowrap">{inr(s.month.amount)}</span> : '—'} hint={s ? plural(s.month.n, 'expense') : ''} icon="receipt" />
        <Kpi label="Pending approval" value={s ? <span className="nowrap">{inr(s.pending.amount)}</span> : '—'} hint={s ? plural(s.pending.n, 'claim') : ''} icon="clock" tone="amber" onClick={() => { setStatus('Submitted'); setPage(1); }} />
        <Kpi label="To reimburse" value={s ? <span className="nowrap">{inr(s.toReimburse.amount)}</span> : '—'} hint={s ? plural(s.toReimburse.n, 'claim') : ''} icon="wallet" tone="green" onClick={() => { setStatus('Approved'); setPage(1); }} />
        <Kpi label="Rejected" value={s ? <span className="nowrap">{inr(s.rejected.amount)}</span> : '—'} hint={s ? plural(s.rejected.n, 'claim') : ''} icon="x" tone="red" onClick={() => { setStatus('Rejected'); setPage(1); }} />
      </div>

      <div className="row wrap between" style={{ gap: 8 }}>
        <div className="row wrap" style={{ gap: 8 }}>
          <Chip active={!status} onClick={() => { setStatus(''); setPage(1); }}>All</Chip>
          {STATUSES.filter((x) => x !== 'Draft' || tab === 'mine').map((x) => <Chip key={x} active={status === x} count={data?.counts?.[x] || 0} onClick={() => { setStatus(x); setPage(1); }}>{x}</Chip>)}
        </div>
        {tabs.length > 1 && <Segmented value={tab} onChange={(v) => { setTab(v); setPage(1); setStatus(v === 'team' ? 'Submitted' : ''); }} options={tabs} label="View" />}
      </div>
      <div className="row wrap" style={{ gap: 8 }}>
        <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search description or employee" style={{ width: 260 }} />
        <SelectInput aria-label="Expense type" value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }} placeholder="All types" options={(meta?.settings.expenseCategories || []).map((c) => c.name)} />
        {tab !== 'mine' && <SelectInput aria-label="Employee" value={uid} onChange={(e) => { setUid(e.target.value); setPage(1); }} placeholder="All employees" options={(meta?.employees || []).filter((e) => (meta?.assignable || []).includes(e.id) || ['admin', 'director'].includes(user?.base || '')).map((e) => ({ value: e.id, label: e.name }))} />}
        <SelectInput aria-label="Mapped to" value={mapped} onChange={(e) => { setMapped(e.target.value); setPage(1); }} placeholder="Mapped to: any" options={[{ value: 'office', label: 'Office' }, { value: 'lead', label: 'Lead / client' }]} />
        <SelectInput aria-label="Project" value={project} onChange={(e) => { setProject(e.target.value); setPage(1); }} placeholder="All projects" options={(meta?.projects || []).map((p) => ({ value: p.id, label: p.name }))} />
        <SelectInput aria-label="Date range" value={range} onChange={(e) => { setRange(e.target.value); setPage(1); }} options={[{ value: 'month', label: 'This month' }, { value: 'last', label: 'Last month' }, { value: '90', label: 'Last 90 days' }, { value: 'year', label: 'This year' }, { value: 'all', label: 'All time' }]} />
      </div>

      <div className="col gap16">
        <div className="table-wrap">
          {loading && !data ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : !data.items.length ? (
            <Empty icon="receipt" title={status === 'Submitted' && tab === 'team' ? 'Nothing waiting for your approval' : 'No expenses match these filters'}>
              {tab === 'mine' && <Button variant="primary" icon="plus" onClick={() => setForm({})}>Add expense</Button>}
            </Empty>
          ) : (
            <>
              <table className="tbl">
                <thead><tr><th>Date</th>{tab !== 'mine' && <th>Employee</th>}<th>Type</th><th className="hide-mobile">Description</th><th className="hide-mobile">Mapped to</th><th className="right">Amount</th><th className="hide-mobile">Proof</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>
                  {data.items.map((e: any) => (
                    <tr key={e.id}>
                      <td className="nowrap">{shortDate(e.date)}</td>
                      {tab !== 'mine' && <td><Person name={e.user_name} src={e.photo} size={28} /></td>}
                      <td>{e.category}</td>
                      <td className="hide-mobile" style={{ maxWidth: 240 }}>{e.description}</td>
                      <td className="hide-mobile">{mappedTxt(e)}</td>
                      <td className="right num strong nowrap">{inr(e.amount)}</td>
                      <td className="hide-mobile">{e.proof ? <a href={e.proof} target="_blank" rel="noreferrer">{e.proof.split('/').pop()!.slice(-14)}</a> : <span className="muted">—</span>}</td>
                      <td><Pill color={statusColor(e.status)}>{e.status}</Pill></td>
                      <td className="actions">
                        {user?.readOnly ? <IconButton icon="eye" label="View" onClick={() => setView(e)} /> : e.canDecide ? (
                          <div className="row gap4"><Button size="sm" variant="success" onClick={() => setDecide({ e, status: 'Approved' })}>Approve</Button><Button size="sm" variant="danger-outline" onClick={() => setDecide({ e, status: 'Rejected' })}>Reject</Button></div>
                        ) : e.canReimburse ? <Button size="sm" onClick={() => reimburse(e)}>Mark reimbursed</Button>
                          : e.mine && ['Draft', 'Submitted', 'Rejected'].includes(e.status) ? (
                            <div className="row gap4"><IconButton icon="edit" label="Edit" onClick={() => setForm(e)} />{e.status !== 'Rejected' && <IconButton icon="trash" label="Delete" onClick={() => remove(e)} />}</div>
                          ) : <IconButton icon="eye" label="View" onClick={() => setView(e)} />}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pagination page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
            </>
          )}
        </div>
        <Card title="By expense type" sub="Submitted, approved and reimbursed · click a type to filter">
          {!data?.byCategory?.length ? <div className="muted small">No expenses yet</div> : <HBars data={data.byCategory} format={(v) => inr(v)} onClick={(l) => { setCategory(l); setPage(1); }} />}
        </Card>
      </div>

      <ExpenseModal expense={form} onClose={() => setForm(null)} onDone={reload} />
      {decide && <DecisionDialog open onClose={() => setDecide(null)} status={decide.status} remarkLabel="Note"
        title={`${decide.status === 'Approved' ? 'Approve' : 'Reject'} ${inr(decide.e.amount)} from ${decide.e.user_name}?`}
        onSubmit={async (reason) => { await post(`/expenses/${decide.e.id}/decide`, { status: decide.status, reason }); toast.success(`Expense ${decide.status.toLowerCase()}`); reload(); }} />}
      <Modal open={!!view} onClose={() => setView(null)} title="Expense" size="sm">
        {view && <div className="col gap12">
          <div className="row between"><b style={{ fontSize: 22, fontFamily: 'var(--font-display)' }}>{inr(view.amount)}</b><Pill color={statusColor(view.status)}>{view.status}</Pill></div>
          <div><b>{view.category}</b> · {shortDate(view.date)} · {view.user_name}</div>
          <div className="slate">{view.description}</div>
          <div className="small">Mapped to: {mappedTxt(view)}{view.project_name ? ` · ${view.project_name}` : ''}</div>
          {view.proof && <a className="file-chip" href={view.proof} target="_blank" rel="noreferrer">View proof</a>}
          {view.decided_by_name && <div className="small muted">Decided by {view.decided_by_name}</div>}
          {view.reject_reason && <Banner tone="danger">{view.reject_reason}</Banner>}
        </div>}
      </Modal>
    </Page>
  );
}

function rangeOf(k: string): { from?: string; to?: string } {
  const d = new Date(); const ymd = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  if (k === 'month') return { from: ymd(new Date(d.getFullYear(), d.getMonth(), 1)) };
  if (k === 'last') return { from: ymd(new Date(d.getFullYear(), d.getMonth() - 1, 1)), to: ymd(new Date(d.getFullYear(), d.getMonth(), 0)) };
  if (k === '90') { const x = new Date(d); x.setDate(x.getDate() - 90); return { from: ymd(x) }; }
  if (k === 'year') return { from: `${d.getFullYear()}-01-01` };
  return {};
}

export function ExpenseModal({ expense, onClose, onDone }: { expense: any | null; onClose: () => void; onDone: () => void }) {
  const { meta } = useMeta(); const toast = useToast(); const { user } = useAuth();
  const editing = expense?.id;
  const [f, setF] = useState<any>({}); const [target, setTarget] = useState<any>(null);
  const [busy, setBusy] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null);
  const [approver, setApprover] = useState<any>(undefined);
  useEffect(() => {
    if (!expense) return; setErr(null);
    setF({ date: expense.date || todayStr(), category: expense.category || 'Client visit', amount: expense.amount ? String(expense.amount) : '', description: expense.description || '', mapped_type: expense.mapped_type || 'office', proof: expense.proof || '' });
    setTarget(expense.lead_id || expense.client_id ? { lead_id: expense.lead_id, client_id: expense.client_id, label: expense.client_name ? `Client · ${expense.client_name}` : `Lead · ${expense.lead_name || ''}` } : null);
    if (approver === undefined) get('/expenses/approver').then((r) => setApprover(r.approver)).catch(() => setApprover(null));
  }, [expense]); // eslint-disable-line react-hooks/exhaustive-deps
  const cat = meta?.settings.expenseCategories?.find((c) => c.name === f.category);
  async function save(draft: boolean) {
    setErr(null);
    if (!f.amount || Number(f.amount) <= 0) return setErr('Enter the amount');
    if (!f.description?.trim()) return setErr('Enter a description');
    if (f.mapped_type === 'lead' && !target) return setErr('Pick the lead or client');
    if (!draft && cat?.proofRequired && !f.proof) return setErr(`Proof is required for ${f.category}`);
    setBusy(draft ? 'draft' : 'submit');
    const body = { ...f, amount: Number(f.amount), lead_id: target?.lead_id || null, client_id: target?.client_id || null, draft };
    try {
      const r = editing ? await put(`/expenses/${editing}`, body) : await post('/expenses', body);
      toast.success(draft ? 'Saved as draft' : r.status === 'Approved' ? 'Expense recorded' : 'Sent for approval'); onDone(); onClose();
    } catch (e: any) { setErr(e.message); } finally { setBusy(null); }
  }
  return (
    <Modal open={!!expense} onClose={onClose} title={editing ? 'Edit expense' : 'Add expense'} size="lg"
      footLeft={user?.base === 'admin' ? 'Admin expenses are recorded as approved' : approver ? `Goes to ${approver.name} (${approver.role}) for approval.` : 'Goes to Admin / Director for approval.'}
      footer={<><Button onClick={() => save(true)} loading={busy === 'draft'} disabled={!!busy}>Save draft</Button><Button variant="primary" icon="send" loading={busy === 'submit'} disabled={!!busy} onClick={() => save(false)}>Submit for approval</Button></>}>
      {expense?.status === 'Rejected' && expense.reject_reason && <Banner tone="danger">Rejected: {expense.reject_reason}. Fix and resubmit.</Banner>}
      <div className="form-grid">
        <TextInput label="Date" required type="date" max={todayStr()} value={f.date || ''} onChange={(e) => setF({ ...f, date: e.target.value })} />
        <SelectInput label="Expense type" required value={f.category || ''} onChange={(e) => setF({ ...f, category: e.target.value })} options={(meta?.settings.expenseCategories || []).map((c) => c.name)} />
        <TextInput label="Amount (₹)" required type="number" min={1} inputMode="numeric" value={f.amount || ''} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder="0" />
        <div className="field spanall"><span>Map this expense to</span>
          <div className="row gap16" style={{ height: 32 }}>
            <label className="check"><input type="radio" name="mapped" checked={f.mapped_type === 'lead'} onChange={() => setF({ ...f, mapped_type: 'lead' })} />A lead / client</label>
            <label className="check"><input type="radio" name="mapped" checked={f.mapped_type === 'office'} onChange={() => setF({ ...f, mapped_type: 'office' })} />Office</label>
          </div>
        </div>
        {f.mapped_type === 'lead' && <div className="spanall"><LeadClientPicker value={target} onChange={setTarget} /></div>}
        <TextArea label="Description" required span="all" rows={2} value={f.description || ''} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Cab to Green Valley with client" />
        <div className="spanall"><FileDrop label="Proof (invoice or payment screenshot)" required={!!cat?.proofRequired} hint={`${cat?.proofRequired ? 'Required' : 'Optional'} for this type · PNG/JPG/PDF`} value={f.proof || null} onUploaded={(u) => setF({ ...f, proof: u || '' })} /></div>
      </div>
      {err && <Banner tone="danger">{err}</Banner>}
    </Modal>
  );
}

