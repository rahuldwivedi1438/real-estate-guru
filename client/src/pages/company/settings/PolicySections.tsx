// Settings → Attendance & leave policy, Status control, Master data.
import { useState } from 'react';
import { Button, Card, Checkbox, IconButton, Pill, TextInput, Toggle } from '../../../components/ui';
import { MoveButtons, PILL_COLORS, ReadOnlyNote, SectionTitle, StringListEditor, useSaveSection, useSettings } from './common';

const BASES: [string, string][] = [['manager', 'Manager'], ['tl', 'Team Leader'], ['executive', 'Sales Executive'], ['hr', 'Reception / HR'], ['director', 'Director']];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/* ---------------- Attendance policy ---------------- */
export function AttendanceSection() {
  const { data } = useSettings(); const { save, busy } = useSaveSection();
  const [p, setP] = useState<any>({ ...data.settings.attendancePolicy });
  const [types, setTypes] = useState<string[]>(data.settings.attendanceTypes);
  const ro = !data.canEdit;
  const must: string[] = p.mustMark || [];
  const setRole = (base: string, k: 'geo' | 'selfie', v: boolean) => setP({ ...p, [base]: { ...(p[base] || {}), [k]: v } });
  return (
    <div className="col gap16">
      <SectionTitle title="Attendance policy" lede="Admin decides who must mark attendance and how it is verified" actions={!ro && <Button variant="primary" icon="save" loading={busy} onClick={() => save('attendance', { attendancePolicy: p, attendanceTypes: types })}>Save changes</Button>} />
      <ReadOnlyNote />
      <Card title="Attendance policy by role" flush>
        <div className="table-wrap" style={{ border: 'none', boxShadow: 'none', borderRadius: 0 }}>
          <table className="tbl">
            <thead><tr><th>Role</th><th>Must mark attendance</th><th className="center">Selfie</th><th className="center">Geo-location</th></tr></thead>
            <tbody>
              {BASES.map(([b, label]) => {
                const on = must.includes(b);
                return (
                  <tr key={b}>
                    <td className="strong">{label}</td>
                    <td><Toggle checked={on} disabled={ro} label={`${label} must mark attendance`} onChange={(v) => setP({ ...p, mustMark: v ? [...must, b] : must.filter((x) => x !== b) })} /></td>
                    <td className="center">{on ? <input type="checkbox" disabled={ro} checked={!!p[b]?.selfie} aria-label={`${label} selfie`} onChange={(e) => setRole(b, 'selfie', e.target.checked)} /> : '—'}</td>
                    <td className="center">{on ? <input type="checkbox" disabled={ro} checked={!!p[b]?.geo} aria-label={`${label} geo-location`} onChange={(e) => setRole(b, 'geo', e.target.checked)} /> : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="small muted" style={{ padding: '12px 20px' }}>Admin does not mark attendance. Selfies and location are captured only at check-in and check-out — never tracked continuously.</div>
      </Card>
      <div className="grid g2">
        <Card title="Shift timings">
          <div className="form-grid two">
            <TextInput label="Shift start" type="time" value={p.shiftStart || ''} disabled={ro} onChange={(e) => setP({ ...p, shiftStart: e.target.value })} />
            <TextInput label="Shift end" type="time" value={p.shiftEnd || ''} disabled={ro} onChange={(e) => setP({ ...p, shiftEnd: e.target.value })} />
            <TextInput label="Late after (minutes)" type="number" min={0} value={p.lateAfterMinutes ?? 15} disabled={ro} onChange={(e) => setP({ ...p, lateAfterMinutes: Number(e.target.value) })} hint="Check-ins after shift start + this are marked late" />
          </div>
        </Card>
        <Card title="Geo-fence" sub="Allow check-in only near the office or a project site">
          <div className="col gap12">
            <div className="toggle-row"><div className="t">Geo-fence check-in</div><Toggle checked={!!p.geoFence} disabled={ro} label="Geo-fence" onChange={(v) => setP({ ...p, geoFence: v })} /></div>
            <div className="form-grid two">
              <TextInput label="Radius (metres)" type="number" min={20} value={p.geoFenceMeters ?? 200} disabled={ro || !p.geoFence} onChange={(e) => setP({ ...p, geoFenceMeters: Number(e.target.value) })} />
              <TextInput label="Office name" value={p.officeName || ''} disabled={ro} onChange={(e) => setP({ ...p, officeName: e.target.value })} />
              <TextInput label="Office latitude" type="number" step="any" value={p.officeLat ?? ''} disabled={ro} onChange={(e) => setP({ ...p, officeLat: Number(e.target.value) })} />
              <TextInput label="Office longitude" type="number" step="any" value={p.officeLng ?? ''} disabled={ro} onChange={(e) => setP({ ...p, officeLng: Number(e.target.value) })} />
            </div>
          </div>
        </Card>
      </div>
      <Card title="Attendance types"><StringListEditor items={types} onChange={setTypes} disabled={ro} placeholder="Add attendance type" /></Card>
    </div>
  );
}

/* ---------------- Leave policy ---------------- */
export function LeaveSection() {
  const { data } = useSettings(); const { save, busy } = useSaveSection();
  const s = data.settings;
  const [types, setTypes] = useState(s.leaveTypes.map((t) => ({ ...t })));
  const [holidays, setHolidays] = useState([...(s.holidays || [])].sort((a, b) => a.date.localeCompare(b.date)));
  const [weekOffs, setWeekOffs] = useState<string[]>(s.weekOffs || []);
  const [chain, setChain] = useState<string>(s.leaveApprovalChain || 'Reporting manager approves; Admin / Director can override');
  const [h, setH] = useState({ date: '', name: '' });
  const ro = !data.canEdit;
  return (
    <div className="col gap16">
      <SectionTitle title="Leave policy" lede="Leave types and quotas, holidays and week-offs" actions={!ro && <Button variant="primary" icon="save" loading={busy} onClick={() => save('leave', { leaveTypes: types, holidays, weekOffs, leaveApprovalChain: chain })}>Save changes</Button>} />
      <ReadOnlyNote />
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <Card title="Leave types & annual quota" actions={!ro && <Button size="sm" icon="plus" onClick={() => setTypes([...types, { name: '', quota: 0 }])}>Add type</Button>}>
          <div className="col gap12">
            {types.map((t, i) => (
              <div key={i} className="row">
                <input className="input" aria-label="Leave type" value={t.name} disabled={ro} placeholder="Leave type" onChange={(e) => setTypes(types.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                <input className="input" style={{ width: 96 }} type="number" min={0} aria-label="Days per year" value={t.quota} disabled={ro} onChange={(e) => setTypes(types.map((x, j) => (j === i ? { ...x, quota: Number(e.target.value) } : x)))} />
                <span className="small muted nowrap">days / yr</span>
                {!ro && <IconButton icon="trash" label={`Remove ${t.name}`} onClick={() => setTypes(types.filter((_, j) => j !== i))} />}
              </div>
            ))}
          </div>
        </Card>
        <Card title="Week-offs & approval">
          <div className="col gap12">
            <div className="row wrap">{DAYS.map((d) => <Checkbox key={d} label={d.slice(0, 3)} disabled={ro} checked={weekOffs.includes(d)} onChange={(v) => setWeekOffs(v ? [...weekOffs, d] : weekOffs.filter((x) => x !== d))} />)}</div>
            <TextInput label="Approval chain" value={chain} disabled={ro} onChange={(e) => setChain(e.target.value)} hint="Leave goes to the reporting manager; Admin and Director don't apply for leave" />
          </div>
        </Card>
      </div>
      <Card title="Holiday calendar">
        <div className="col gap12">
          {holidays.map((x, i) => (
            <div key={`${x.date}${i}`} className="row between" style={{ borderBottom: '1px solid #EEF2F6', paddingBottom: 8 }}>
              <span><b className="num">{x.date}</b> · {x.name}</span>
              {!ro && <IconButton icon="trash" label={`Remove ${x.name}`} onClick={() => setHolidays(holidays.filter((_, j) => j !== i))} />}
            </div>
          ))}
          {!holidays.length && <span className="muted">No holidays added</span>}
          {!ro && (
            <div className="row wrap" style={{ alignItems: 'flex-end' }}>
              <TextInput label="Date" type="date" value={h.date} onChange={(e) => setH({ ...h, date: e.target.value })} />
              <TextInput label="Holiday" value={h.name} placeholder="e.g. Diwali" onChange={(e) => setH({ ...h, name: e.target.value })} />
              <Button icon="plus" disabled={!h.date || !h.name.trim()} onClick={() => { setHolidays([...holidays, { date: h.date, name: h.name.trim() }].sort((a, b) => a.date.localeCompare(b.date))); setH({ date: '', name: '' }); }}>Add holiday</Button>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}

/* ---------------- Status control ---------------- */
export function StatusSection() {
  const { data } = useSettings(); const { save, busy } = useSaveSection();
  const s = data.settings;
  const [lead, setLead] = useState(s.leadStatuses.map((x) => ({ ...x })));
  const [sub, setSub] = useState<string[]>(s.leadSubStatuses);
  const [client, setClient] = useState<string[]>(s.clientStatuses);
  const [project, setProject] = useState<string[]>(s.projectStatuses);
  const ro = !data.canEdit;
  const patch = (i: number, k: string, v: unknown) => setLead(lead.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const move = (i: number, d: number) => { const a = [...lead]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; setLead(a); };
  return (
    <div className="col gap16">
      <SectionTitle title="Status control" lede="Custom lead, client and project statuses. Order here is the order everywhere." actions={!ro && <Button variant="primary" icon="save" loading={busy} onClick={() => save('status', { leadStatuses: lead, leadSubStatuses: sub, clientStatuses: client, projectStatuses: project })}>Save changes</Button>} />
      <ReadOnlyNote />
      <Card title="Lead status control" actions={!ro && <Button size="sm" icon="plus" onClick={() => setLead([...lead, { name: '', color: 'gray', proofRequired: false, closes: false }])}>Add status</Button>} flush>
        <div className="table-wrap" style={{ border: 'none', boxShadow: 'none', borderRadius: 0 }}>
          <table className="tbl">
            <thead><tr><th>Lead status</th><th>Colour</th><th className="center">Proof required</th><th className="center">Closes the lead</th><th aria-label="Order" /></tr></thead>
            <tbody>
              {lead.map((x, i) => (
                <tr key={i}>
                  <td>{ro ? <Pill color={x.color}>{x.name}</Pill> : <input className="input" aria-label="Status name" value={x.name} onChange={(e) => patch(i, 'name', e.target.value)} style={{ minWidth: 180 }} />}</td>
                  <td>
                    <div className="row gap4">
                      <select className="select" style={{ width: 110 }} value={x.color} disabled={ro} aria-label="Colour" onChange={(e) => patch(i, 'color', e.target.value)}>{PILL_COLORS.map((c) => <option key={c}>{c}</option>)}</select>
                      {!ro && <Pill color={x.color}>{x.name || 'Preview'}</Pill>}
                    </div>
                  </td>
                  <td className="center"><Toggle checked={x.proofRequired} disabled={ro} label={`${x.name} proof required`} onChange={(v) => patch(i, 'proofRequired', v)} /></td>
                  <td className="center"><Toggle checked={x.closes} disabled={ro || x.name === 'Token received'} label={`${x.name} closes lead`} onChange={(v) => patch(i, 'closes', v)} /></td>
                  <td className="actions">{!ro && <span className="row gap4"><MoveButtons index={i} length={lead.length} onMove={(d) => move(i, d)} label={x.name} />
                    <IconButton icon="trash" label={`Remove ${x.name}`} disabled={['New', 'Token received'].includes(x.name)} onClick={() => setLead(lead.filter((_, j) => j !== i))} /></span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="small muted" style={{ padding: '12px 20px' }}>“New” and “Token received” are system statuses — “Token received” converts a lead into a client. Every status change needs a reason; proof is asked for where switched on.</div>
      </Card>
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <Card title="Lead sub-statuses / reasons"><StringListEditor items={sub} onChange={setSub} disabled={ro} placeholder="Add reason" /></Card>
        <Card title="Client status control"><StringListEditor items={client} onChange={setClient} disabled={ro} placeholder="Add client status" reorder /></Card>
        <Card title="Project status control"><StringListEditor items={project} onChange={setProject} disabled={ro} placeholder="Add project status" reorder /></Card>
      </div>
    </div>
  );
}

/* ---------------- Master data ---------------- */
export function MasterSection() {
  const { data } = useSettings(); const { save, busy } = useSaveSection();
  const s = data.settings;
  const [m, setM] = useState({ sources: s.sources, unitTypes: s.unitTypes, amenities: s.amenities, requestCategories: s.requestCategories, propertyTypes: s.propertyTypes });
  const [cats, setCats] = useState(s.expenseCategories.map((c) => ({ ...c })));
  const ro = !data.canEdit;
  const lists: [keyof typeof m, string, string][] = [
    ['sources', 'Lead sources', 'Add source'], ['unitTypes', 'Unit types', 'Add unit type'], ['propertyTypes', 'Property types', 'Add property type'],
    ['amenities', 'Amenities', 'Add amenity'], ['requestCategories', 'Admin request categories', 'Add category'],
  ];
  return (
    <div className="col gap16">
      <SectionTitle title="Master data" lede="Drop-down lists used across leads, projects, expenses and requests" actions={!ro && <Button variant="primary" icon="save" loading={busy} onClick={() => save('master', { ...m, expenseCategories: cats })}>Save changes</Button>} />
      <ReadOnlyNote />
      <div className="grid g2" style={{ alignItems: 'start' }}>
        {lists.map(([k, title, ph]) => <Card key={k} title={title}><StringListEditor items={m[k]} onChange={(v) => setM({ ...m, [k]: v })} disabled={ro} placeholder={ph} /></Card>)}
        <Card title="Expense categories" actions={!ro && <Button size="sm" icon="plus" onClick={() => setCats([...cats, { name: '', proofRequired: false }])}>Add</Button>}>
          <div className="col gap12">
            {cats.map((c, i) => (
              <div key={i} className="row">
                <input className="input" aria-label="Category" value={c.name} disabled={ro} onChange={(e) => setCats(cats.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                <Checkbox label="Proof required" disabled={ro} checked={c.proofRequired} onChange={(v) => setCats(cats.map((x, j) => (j === i ? { ...x, proofRequired: v } : x)))} />
                {!ro && <IconButton icon="trash" label={`Remove ${c.name}`} onClick={() => setCats(cats.filter((_, j) => j !== i))} />}
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
