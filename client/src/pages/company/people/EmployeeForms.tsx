// Add / edit employee modal and the deactivate / delete flow with forced reassignment.
import { useEffect, useState } from 'react';
import { Banner, Button, FileDrop, Modal, SelectInput, TextInput, useToast } from '../../../components/ui';
import { del, get, post, put } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { useMeta } from '../../../lib/meta';
import { EmployeeSelect } from './shared';

const EMPTY = {
  name: '', emp_code: '', mobile: '', whatsapp: '', email: '', address: '', dob: '', role_id: '', manager_id: '', joining_date: '', photo: '',
  id_proof_type: 'Aadhaar', id_proof_no: '', id_proof_file: '', emergency_name: '', emergency_relation: '', emergency_mobile: '',
  bank_name: '', bank_account: '', bank_ifsc: '', monthly_target: '0',
};
type Form = typeof EMPTY;

export function EmployeeModal({ open, onClose, onSaved, employee }: { open: boolean; onClose: () => void; onSaved: (id: number) => void; employee?: any }) {
  const { meta, reloadMeta } = useMeta(); const { user } = useAuth(); const toast = useToast();
  const [f, setF] = useState<Form>(EMPTY); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [sameWa, setSameWa] = useState(true);
  const [full, setFull] = useState<any>(null);
  useEffect(() => {
    if (!open) return; setErr(null);
    const fill = (emp: any) => {
      const o: any = { ...EMPTY };
      for (const k of Object.keys(EMPTY)) o[k] = emp[k] == null ? '' : String(emp[k]);
      o.bank_account = emp.bank_account_full ?? ''; setF(o); setSameWa(!emp.whatsapp || emp.whatsapp === emp.mobile); setFull(emp);
    };
    if (employee?.__partial) { setFull(null); get(`/employees/${employee.id}`).then((r) => fill(r.employee)).catch((e) => setErr(e.message)); }
    else if (employee) fill(employee);
    else {
      setF({ ...EMPTY, joining_date: new Date().toISOString().slice(0, 10) }); setSameWa(true);
      get('/employees/next-code').then((r) => setF((x) => ({ ...x, emp_code: x.emp_code || r.code }))).catch(() => {});
    }
  }, [open, employee]);
  const set = (k: keyof Form) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const role = meta?.roles.find((r) => String(r.id) === f.role_id);
  const needsManager = role && !['admin', 'director'].includes(role.base);
  const roleOpts = (meta?.roles || []).filter((r) => r.status === 'Active' && (r.base !== 'admin' || user?.base === 'admin')).map((r) => ({ value: r.id, label: r.name }));

  async function save() {
    setErr(null);
    if (!f.name.trim()) return setErr('Enter the full name');
    if (f.mobile.replace(/\D/g, '').length < 10) return setErr('Enter a 10-digit mobile number');
    if (!f.role_id) return setErr('Choose a role');
    if (needsManager && !f.manager_id) return setErr('Choose a reporting manager');
    setBusy(true);
    const body: any = { ...f, whatsapp: sameWa ? f.mobile : f.whatsapp, monthly_target: Number(f.monthly_target) || 0 };
    if (employee && !f.bank_account) delete body.bank_account;
    if (employee && full && f.id_proof_no === (full.id_proof_no ?? '')) delete body.id_proof_no;
    if (employee && !full) { setBusy(false); setErr('Still loading employee details'); return; }
    try {
      const r = employee ? await put(`/employees/${employee.id}`, body) : await post('/employees', body);
      toast.success(employee ? 'Employee updated' : `${f.name} added — they can log in with their mobile number`);
      await reloadMeta(); onSaved(employee ? employee.id : r.id); onClose();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }

  return (
    <Modal open={open} onClose={onClose} size="lg" title={employee ? `Edit ${employee.name}` : 'Add employee'} sub={employee ? undefined : 'They log in with their mobile number and an OTP'}
      footLeft={err ? undefined : 'Mobile number is the login ID'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="check" loading={busy} onClick={save}>{employee ? 'Save changes' : 'Add employee'}</Button></>}>
      {err && <Banner tone="danger">{err}</Banner>}
      <div className="form-grid">
        <div className="form-section">Basic details</div>
        <TextInput label="Full name" required value={f.name} onChange={(e) => set('name')(e.target.value)} placeholder="Name" />
        <TextInput label="Employee ID" value={f.emp_code} onChange={(e) => set('emp_code')(e.target.value)} hint={employee ? undefined : 'Auto-generated, editable'} />
        <TextInput label="Mobile number" required type="tel" value={f.mobile} onChange={(e) => set('mobile')(e.target.value)} placeholder="+91" hint="Used for login" disabled={!!user?.impersonator && employee?.id === user?.id} />
        <div className="field">
          <span>WhatsApp number</span>
          {sameWa ? <label className="check" style={{ height: 40 }}><input type="checkbox" checked onChange={() => setSameWa(false)} />Same as mobile</label>
            : <input className="input" type="tel" value={f.whatsapp} onChange={(e) => set('whatsapp')(e.target.value)} placeholder="+91" />}
        </div>
        <TextInput label="Email" type="email" value={f.email} onChange={(e) => set('email')(e.target.value)} placeholder="name@company.in" />
        <TextInput label="Date of birth" type="date" value={f.dob} onChange={(e) => set('dob')(e.target.value)} />
        <TextInput label="Address" span={3} value={f.address} onChange={(e) => set('address')(e.target.value)} />

        <div className="form-section">Role & reporting</div>
        <SelectInput label="Role" required value={f.role_id} onChange={(e) => set('role_id')(e.target.value)} options={roleOpts} placeholder="Choose role" disabled={employee?.id === user?.id} />
        <EmployeeSelect label="Reporting manager / TL" required={!!needsManager} value={f.manager_id} onChange={set('manager_id')} placeholder={needsManager ? 'Choose manager' : 'None'}
          filter={(e) => ['admin', 'director', 'manager', 'tl'].includes(e.base) && e.id !== employee?.id} hint={needsManager ? 'Drives data visibility and approvals' : 'Optional for Admin / Director'} />
        <TextInput label="Joining date" type="date" value={f.joining_date} onChange={(e) => set('joining_date')(e.target.value)} />
        <TextInput label="Monthly sales target (units)" type="number" min={0} value={f.monthly_target} onChange={(e) => set('monthly_target')(e.target.value)} />

        <div className="form-section">ID proof & emergency contact</div>
        <SelectInput label="ID proof type" value={f.id_proof_type} onChange={(e) => set('id_proof_type')(e.target.value)} options={['Aadhaar', 'PAN', 'Passport', 'Driving licence', 'Voter ID']} />
        <TextInput label="ID number" value={f.id_proof_no} onChange={(e) => set('id_proof_no')(e.target.value)} hint={f.id_proof_type === 'Aadhaar' ? 'Stored masked — only last 4 digits kept' : undefined} />
        <FileDrop label="ID proof file" value={f.id_proof_file || null} onUploaded={(u) => set('id_proof_file')(u || '')} />
        <TextInput label="Emergency contact name" value={f.emergency_name} onChange={(e) => set('emergency_name')(e.target.value)} />
        <TextInput label="Relation" value={f.emergency_relation} onChange={(e) => set('emergency_relation')(e.target.value)} />
        <TextInput label="Emergency mobile" type="tel" value={f.emergency_mobile} onChange={(e) => set('emergency_mobile')(e.target.value)} />

        <div className="form-section">Bank details for reimbursement (optional)</div>
        <TextInput label="Bank name" value={f.bank_name} onChange={(e) => set('bank_name')(e.target.value)} />
        <TextInput label="Account number" value={f.bank_account} onChange={(e) => set('bank_account')(e.target.value)} placeholder={full?.bank_account ? `${full.bank_account} (unchanged)` : ''} />
        <TextInput label="IFSC" value={f.bank_ifsc} onChange={(e) => set('bank_ifsc')(e.target.value.toUpperCase())} />
        <FileDrop label="Photo" hint="PNG or JPG" accept="image/*" value={f.photo || null} onUploaded={(u) => set('photo')(u || '')} />
      </div>
    </Modal>
  );
}

/** Deactivate or delete: shows open work, forces reassignment (PRD §3 rules), then revokes sessions. */
export function DeactivateModal({ open, onClose, employee, mode = 'deactivate', onDone }: { open: boolean; onClose: () => void; employee: any; mode?: 'deactivate' | 'delete'; onDone: () => void }) {
  const toast = useToast(); const { reloadMeta, meta } = useMeta(); const { user } = useAuth();
  const [work, setWork] = useState<{ leads: number; clients: number; reports: number } | null>(null);
  const [to, setTo] = useState(''); const [mgr, setMgr] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!open || !employee) return; setErr(null); setTo(''); setMgr(employee.manager_id ? String(employee.manager_id) : ''); setWork(null);
    get(`/employees/${employee.id}/open-work`).then(setWork).catch((e) => setErr(e.message));
  }, [open, employee]);
  const assignable = new Set(meta?.assignable || []);
  async function go() {
    setBusy(true); setErr(null);
    try {
      const body = { reassign_to: to || undefined, new_manager_id: mgr || undefined };
      if (mode === 'delete') await del(`/employees/${employee.id}`, body); else await post(`/employees/${employee.id}/deactivate`, body);
      toast.success(mode === 'delete' ? `${employee.name} moved to the recycle bin` : `${employee.name} deactivated and logged out of all devices`);
      await reloadMeta(); onDone(); onClose();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  if (!employee) return null;
  const needs = work && (work.leads > 0 || work.clients > 0);
  return (
    <Modal open={open} onClose={onClose} title={`${mode === 'delete' ? 'Delete' : 'Deactivate'} ${employee.name}?`} size="sm"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="danger" loading={busy} disabled={!work || (!!needs && !to) || (!!work?.reports && !mgr)} onClick={go}>{mode === 'delete' ? 'Delete employee' : 'Deactivate'}</Button></>}>
      <div className="slate">{mode === 'delete' ? 'The employee goes to the recycle bin for 30 days, restorable by Admin.' : 'They lose access immediately and are logged out of every device. History is kept.'}</div>
      {!work ? <div className="muted">Checking open work…</div> : (
        <>
          {needs ? <Banner tone="warn">{employee.name} has {work.leads} open lead{work.leads === 1 ? '' : 's'} and {work.clients} client{work.clients === 1 ? '' : 's'}. Reassign them first.</Banner>
            : <Banner tone="ok">No open leads or clients to reassign.</Banner>}
          {needs && <EmployeeSelect label="Reassign leads and clients to" required value={to} onChange={setTo} placeholder="Choose employee"
            filter={(e) => e.id !== employee.id && (assignable.has(e.id) || e.id === user?.id)} hint="Another executive in your team, or yourself" />}
          {work.reports > 0 && <EmployeeSelect label={`New manager for ${work.reports} direct report${work.reports === 1 ? '' : 's'}`} required value={mgr} onChange={setMgr}
            filter={(e) => e.id !== employee.id && ['admin', 'director', 'manager', 'tl'].includes(e.base)} />}
        </>
      )}
      {err && <Banner tone="danger">{err}</Banner>}
    </Modal>
  );
}
