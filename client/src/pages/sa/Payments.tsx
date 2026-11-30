// Payments & invoices (PRD §5.5): payment log with filters, CSV export, GST tax invoices.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Page } from '../../layouts/Shell';
import { Button, ConfirmDialog, Empty, ErrorState, IconButton, Kpi, Loading, PageHeader, Pagination, Pill, SearchInput, Segmented, useToast } from '../../components/ui';
import { useDebounced, useFetch } from '../../lib/hooks';
import { download, get, post } from '../../lib/api';
import { date, inr, inrShort, num } from '../../lib/format';
import { statusColor } from '../../lib/meta';
import { InvoiceModal, durationLabel, useSaCan } from './components';

export default function SaPayments() {
  const can = useSaCan(); const toast = useToast();
  const [q, setQ] = useState(''); const dq = useDebounced(q);
  const [status, setStatus] = useState(''); const [plan, setPlan] = useState(''); const [method, setMethod] = useState('');
  const [range, setRange] = useState('month'); const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const [page, setPage] = useState(1); const [pageSize, setPageSize] = useState(25);
  const [invoice, setInvoice] = useState<number | null>(null); const [refund, setRefund] = useState<any>(null);
  const [plans, setPlans] = useState<any[]>([]);
  useEffect(() => { get('/meta/platform').then((m) => setPlans(m.plans)).catch(() => {}); }, []);
  const filters = { q: dq, status, plan, method, range, from: range === 'custom' ? from : undefined, to: range === 'custom' ? to : undefined };
  useEffect(() => setPage(1), [dq, status, plan, method, range, from, to, pageSize]);
  const { data, error, loading, reload } = useFetch<any>('/sa/payments', { ...filters, page, pageSize });

  return (
    <Page>
      <PageHeader title="Payments" lede="Every subscription payment with GST invoice"
        actions={can('payments', 'export') && <Button icon="export" onClick={() => download('/sa/payments/export', filters, 'payments.csv')}>Export CSV</Button>} />
      {data && <div className="grid g4">
        <Kpi label="Collected this month" value={inrShort(data.summary.monthAmount)} hint={`${num(data.summary.monthCount)} payments`} icon="rupee" tone="green" />
        <Kpi label="GST collected" value={inrShort(data.summary.monthTax)} hint={`${data.summary.gstPct}% on all plans`} icon="receipt" />
        <Kpi label="Failed payments" value={num(data.summary.failed)} hint="This month · retry links sent" icon="alert" tone="red" onClick={() => { setStatus('Failed'); }} />
        <Kpi label="Autopay customers" value={num(data.summary.autopay)} hint={`${data.summary.paidCustomers ? Math.round((data.summary.autopay / data.summary.paidCustomers) * 100) : 0}% of paid plans`} icon="refresh" />
      </div>}

      <div className="sa-filters">
        <SearchInput value={q} onChange={setQ} placeholder="Search customer, invoice or transaction ID" style={{ width: 320, maxWidth: '100%' }} />
        <select className="select" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Status: All</option>{['Success', 'Failed', 'Pending', 'Refunded'].map((s) => <option key={s}>{s}</option>)}
        </select>
        <select className="select" aria-label="Plan" value={plan} onChange={(e) => setPlan(e.target.value)}>
          <option value="">Plan: All</option>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select className="select" aria-label="Method" value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="">Method: All</option>{(data?.methods || []).map((m: string) => <option key={m}>{m}</option>)}
        </select>
        <Segmented value={range} onChange={setRange} label="Date range" options={[{ value: 'month', label: '30 days' }, { value: 'year', label: 'This year' }, { value: 'all', label: 'All time' }, { value: 'custom', label: 'Custom' }]} />
        {range === 'custom' && <>
          <input className="input" type="date" aria-label="From" style={{ width: 160, height: 38 }} value={from} onChange={(e) => setFrom(e.target.value)} />
          <input className="input" type="date" aria-label="To" style={{ width: 160, height: 38 }} value={to} onChange={(e) => setTo(e.target.value)} />
        </>}
      </div>

      {error ? <ErrorState message={error} onRetry={reload} /> : !data ? <Loading /> : (
        <div className="table-wrap" style={{ opacity: loading ? 0.6 : 1 }}>
          {!data.items.length ? <Empty icon="card" title="No payments match these filters" /> : <>
            <table className="tbl">
              <thead><tr><th>Date</th><th>Customer</th><th>Plan</th><th className="right">List price</th><th className="right">Discount</th><th className="right">GST</th><th className="right">Paid</th><th>Method</th><th>Transaction</th><th>Status</th><th>Invoice</th></tr></thead>
              <tbody>{data.items.map((p: any) => (
                <tr key={p.id}>
                  <td className="nowrap">{date(p.created_at)}</td>
                  <td className="nowrap"><Link to={`/sa/customers/${p.company_id}`} className="strong">{p.company}</Link></td>
                  <td className="nowrap">{p.plan} · {durationLabel(p.months)}</td>
                  <td className="right num nowrap">{inr(p.list_price)}</td>
                  <td className="right num nowrap">{p.discount ? inr(p.discount) : '—'}</td>
                  <td className="right num nowrap">{inr(p.tax)}</td>
                  <td className="right num strong nowrap">{inr(p.amount)}</td>
                  <td className="nowrap">{p.method}</td>
                  <td className="small muted">{p.txn_id}</td>
                  <td><Pill color={statusColor(p.status)}>{p.status}</Pill></td>
                  <td className="actions">
                    {p.invoice_no ? <IconButton icon="download" label={`Invoice ${p.invoice_no}`} onClick={() => setInvoice(p.id)} /> : '—'}
                    {p.status === 'Success' && can('payments', 'edit') && <IconButton icon="refresh" label="Mark refunded" onClick={() => setRefund(p)} />}
                  </td>
                </tr>
              ))}</tbody>
              <tfoot><tr><td colSpan={5} className="strong" style={{ padding: '12px 14px' }}>Successful in view</td>
                <td className="right num strong nowrap" style={{ padding: '12px 14px' }}>{inr(data.totals.tax)}</td><td className="right num strong nowrap" style={{ padding: '12px 14px' }}>{inr(data.totals.amount)}</td><td colSpan={4} /></tr></tfoot>
            </table>
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} onPageSize={setPageSize} />
          </>}
        </div>
      )}
      <InvoiceModal paymentId={invoice} onClose={() => setInvoice(null)} />
      <ConfirmDialog open={!!refund} onClose={() => setRefund(null)} title="Mark payment as refunded?" confirmLabel="Mark refunded" danger
        message={refund && `${refund.company} · ${inr(refund.amount)} · ${refund.txn_id}. Process the refund in the Razorpay dashboard first.`} reasonLabel="Reason" reasonRequired
        onConfirm={async (r) => { await post(`/sa/payments/${refund.id}/refund`, { reason: r }); toast.success('Payment marked refunded'); reload(); }} />
    </Page>
  );
}
