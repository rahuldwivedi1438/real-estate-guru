// Import leads from CSV (PRD §7.2; design: ad-import): template → column mapping → preview & checks → import.
import { useMemo, useRef, useState } from 'react';
import { Icon } from '../../../components/Icon';
import { Banner, Button, Checkbox, Kpi, Modal, SelectInput, useToast } from '../../../components/ui';
import { post } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { num } from '../../../lib/format';
import { useMeta } from '../../../lib/meta';
import { IMPORT_FIELDS, csvDownload, parseCsv } from './shared';

type Check = { valid: number; duplicates: { row: number; mobile: string; name: string; reason: string }[]; errors: { row: number; mobile: string; name: string; reason: string }[] };

export function ImportModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { user, can } = useAuth();
  const { meta } = useMeta();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [fileName, setFileName] = useState('');
  const [header, setHeader] = useState<string[]>([]);
  const [data, setData] = useState<string[][]>([]);
  const [map, setMap] = useState<Record<string, number>>({});
  const [defaultSource, setDefaultSource] = useState('');
  const [rr, setRr] = useState<number[]>([]);
  const [check, setCheck] = useState<Check | null>(null);
  const [result, setResult] = useState<{ created: number } & Omit<Check, 'valid'> | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  function reset() { setStep(1); setFileName(''); setHeader([]); setData([]); setMap({}); setCheck(null); setResult(null); setErr(null); setRr([]); }
  function close() { reset(); onClose(); }

  function template() {
    csvDownload('leads-import-template.csv', [IMPORT_FIELDS.map((f) => f.label), ['98765 43210', 'Ankit Jain', 'ankit@example.com', '', 'Mumbai', 'Powai', meta?.projects[0]?.name || '', '2 BHK', '8500000', '10000000', 'Self-use', '1–3 months', 'Website', 'Diwali offer', 'Hot', 'New', '']]);
  }

  async function onFile(f?: File | null) {
    if (!f) return;
    setErr(null);
    if (!/\.csv$/i.test(f.name)) { setErr('Upload a .csv file. In Excel use File → Save as → CSV (UTF-8).'); return; }
    if (f.size > 8 * 1024 * 1024) { setErr('File is larger than 8 MB'); return; }
    const rows = parseCsv(await f.text());
    if (rows.length < 2) { setErr('The file needs a header row and at least one lead'); return; }
    const h = rows[0].map((x) => x.trim());
    const guess: Record<string, number> = {};
    for (const fld of IMPORT_FIELDS) {
      const idx = h.findIndex((col) => { const c = col.toLowerCase().replace(/\s*\(.*\)\s*/, '').trim(); return c === fld.label.toLowerCase().replace(/\s*\(.*\)\s*/, '') || fld.aliases.includes(c); });
      if (idx >= 0 && !Object.values(guess).includes(idx)) guess[fld.key] = idx;
    }
    setFileName(f.name); setHeader(h); setData(rows.slice(1)); setMap(guess); setStep(2);
  }

  const rows = useMemo(() => data.map((r) => {
    const o: Record<string, string> = {};
    for (const [k, idx] of Object.entries(map)) if (idx >= 0) o[k] = (r[idx] ?? '').trim();
    if (!o.source && defaultSource) o.source = defaultSource;
    return o;
  }), [data, map, defaultSource]);

  async function runCheck() {
    if (map.mobile === undefined || map.mobile < 0) { setErr('Map the Mobile number column — it is required'); return; }
    setBusy(true); setErr(null);
    try { setCheck(await post('/leads/import', { rows, dryRun: true, fileName, defaultSource })); setStep(3); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  async function runImport() {
    setBusy(true); setErr(null);
    try {
      const r = await post('/leads/import', { rows, fileName, defaultSource, assign: rr.length ? { mode: 'roundrobin', ids: rr } : undefined });
      setResult(r); setStep(4); toast.success(`${num(r.created)} leads imported`); onDone();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  function downloadIssues(list: Check['errors'], name: string) {
    csvDownload(name, [['Row', 'Mobile', 'Name', 'Problem'], ...list.map((e) => [e.row, e.mobile, e.name, e.reason])]);
  }

  const execs = (meta?.employees || []).filter((e) => e.status === 'Active' && meta?.assignable.includes(e.id) && ['executive', 'tl'].includes(e.base));
  const sub = user?.subscription;
  const left = sub ? sub.limits.leads - sub.usage.leads : Infinity;
  const steps = ['Upload file', 'Map columns', 'Preview & check', 'Done'];

  return (
    <Modal open={open} onClose={close} title="Import leads" sub="CSV file · mobile number is the only required column" size="lg"
      footer={<>
        {step === 2 && <><Button onClick={() => setStep(1)}>Back</Button><Button variant="primary" loading={busy} onClick={runCheck} icon="checkCircle">Check {num(rows.length)} rows</Button></>}
        {step === 3 && <><Button onClick={() => setStep(2)}>Back</Button><Button variant="primary" loading={busy} disabled={!check?.valid} onClick={runImport} icon="import">Import {num(check?.valid || 0)} leads</Button></>}
        {(step === 1 || step === 4) && <Button onClick={close}>{step === 4 ? 'Close' : 'Cancel'}</Button>}
      </>}>
      <ol className="row wrap" style={{ listStyle: 'none', margin: 0, padding: 0, gap: 6 }}>
        {steps.map((s, i) => (
          <li key={s} className={`pill ${i + 1 === step ? 'violet' : i + 1 < step ? 'green' : 'gray'}`}>{i + 1 < step ? <Icon name="check" size={12} /> : <span>{i + 1}</span>} {s}</li>
        ))}
      </ol>

      {step === 1 && (
        <div className="col gap16">
          <Banner tone="info" action={<Button size="sm" icon="download" onClick={template}>Download template</Button>}>Use our template, or any CSV with a header row. Duplicates by mobile are skipped and imports count against your plan's lead limit ({num(Math.max(0, left))} left).</Banner>
          <button type="button" className="dropzone" style={{ padding: 32 }} onClick={() => fileRef.current?.click()}
            onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer.files?.[0]); }}>
            <Icon name="upload" size={26} /><span>Click to upload or drag and drop your CSV</span><span className="muted">Excel? Save as CSV (UTF-8) first · up to 8 MB</span>
          </button>
          <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      )}

      {step === 2 && (
        <div className="col gap12">
          <div className="small slate"><b>{fileName}</b> · {num(data.length)} rows · match each field to a column in your file</div>
          <div className="form-grid">
            {IMPORT_FIELDS.map((fld) => (
              <SelectInput key={fld.key} label={fld.label} required={fld.required} value={map[fld.key] ?? -1}
                options={[{ value: -1, label: '— Skip —' }, ...header.map((h, i) => ({ value: i, label: h || `Column ${i + 1}` }))]}
                onChange={(e) => setMap((m) => ({ ...m, [fld.key]: Number(e.target.value) }))} />
            ))}
            <SelectInput label="Source when blank" value={defaultSource} placeholder="Other" options={meta?.settings.sources || []} onChange={(e) => setDefaultSource(e.target.value)} />
          </div>
          <div className="table-wrap">
            <table className="tbl"><thead><tr>{['mobile', 'name', 'projects', 'source', 'budget_max'].map((k) => <th key={k}>{IMPORT_FIELDS.find((f) => f.key === k)?.label}</th>)}</tr></thead>
              <tbody>{rows.slice(0, 4).map((r, i) => <tr key={i}>{['mobile', 'name', 'projects', 'source', 'budget_max'].map((k) => <td key={k}>{r[k] || <span className="muted">—</span>}</td>)}</tr>)}</tbody></table>
          </div>
        </div>
      )}

      {step === 3 && check && (
        <div className="col gap16">
          <div className="grid g3">
            <Kpi label="Ready to import" value={num(check.valid)} icon="checkCircle" tone="green" />
            <Kpi label="Duplicates skipped" value={num(check.duplicates.length)} icon="copy" tone="amber" hint={check.duplicates.length ? <button type="button" className="btn btn-ghost btn-sm" style={{ padding: 0, minHeight: 0 }} onClick={() => downloadIssues(check.duplicates, 'import-duplicates.csv')}>Download list</button> : undefined} />
            <Kpi label="Rows with errors" value={num(check.errors.length)} icon="alert" tone="red" hint={check.errors.length ? <button type="button" className="btn btn-ghost btn-sm" style={{ padding: 0, minHeight: 0 }} onClick={() => downloadIssues(check.errors, 'import-errors.csv')}>Download errors file</button> : undefined} />
          </div>
          {check.valid > left && <Banner tone="danger">Only {num(Math.max(0, left))} leads left on your plan. Upgrade or import a smaller file.</Banner>}
          {check.errors.length > 0 && (
            <div className="table-wrap"><table className="tbl"><thead><tr><th>Row</th><th>Mobile</th><th>Problem</th></tr></thead>
              <tbody>{check.errors.slice(0, 5).map((e) => <tr key={e.row}><td>{e.row}</td><td>{e.mobile || '—'}</td><td className="slate">{e.reason}</td></tr>)}</tbody></table></div>
          )}
          {can('leads', 'assign') && (
            <div className="card tight" style={{ boxShadow: 'none' }}>
              <div className="strong">Assignment rule <span className="muted" style={{ fontWeight: 400 }}>(optional)</span></div>
              <div className="small muted mb8">Round-robin: new leads are shared equally among the people you tick. Leave empty to import unassigned.</div>
              <div className="row wrap" style={{ gap: 14 }}>
                {execs.map((e) => <Checkbox key={e.id} label={`${e.name}`} checked={rr.includes(e.id)} onChange={(v) => setRr((x) => (v ? [...x, e.id] : x.filter((y) => y !== e.id)))} />)}
              </div>
            </div>
          )}
        </div>
      )}

      {step === 4 && result && (
        <div className="col gap12" style={{ alignItems: 'center', textAlign: 'center', padding: '12px 0' }}>
          <span className="kpi-icon" style={{ width: 56, height: 56, borderRadius: 18, background: '#DCFCE7', color: '#166534', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="checkCircle" size={28} /></span>
          <h2 style={{ fontSize: 20 }}>{num(result.created)} leads imported</h2>
          <div className="slate">{num(result.duplicates.length)} duplicates skipped · {num(result.errors.length)} rows had errors{rr.length ? ` · assigned round-robin to ${rr.length} people` : ''}</div>
          {(result.errors.length + result.duplicates.length) > 0 && <Button icon="download" onClick={() => downloadIssues([...result.errors, ...result.duplicates], 'import-issues.csv')}>Download skipped rows</Button>}
        </div>
      )}
      {err && <Banner tone="danger">{err}</Banner>}
    </Modal>
  );
}
