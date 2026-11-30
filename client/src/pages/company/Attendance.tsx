// Attendance (PRD §6.7): my check-in/out (GPS + selfie per policy), month calendar, team/company day view,
// HR/Admin marking on behalf, monthly report export.
import { useCallback, useEffect, useState } from 'react';
import { Page } from '../../layouts/Shell';
import { Icon } from '../../components/Icon';
import {
  Avatar, Banner, Button, Card, Empty, ErrorState, Kpi, Loading, Modal, PageHeader, Person, Pill, SearchInput, SelectInput, Tabs, TextInput, useToast,
} from '../../components/ui';
import { download, post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useFetch } from '../../lib/hooks';
import { useMeta, statusColor } from '../../lib/meta';
import { time, todayStr } from '../../lib/format';
import { AttendanceSummary, EmployeeSelect, MonthCalendar, SelfieCapture, monthLabel, shiftMonth, thisMonth } from './people/shared';

const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (d: string) => { const x = new Date(`${d}T00:00:00`); return `${WD[x.getDay()]} ${x.getDate()} ${MON[x.getMonth()]} ${x.getFullYear()}`; };

export default function Attendance() {
  const { user, can } = useAuth();
  const me = useFetch<any>('/attendance/me', { month: thisMonth() });
  const mustMark = me.data?.policy?.mustMark;
  const teamView = user?.base !== 'executive';
  const [tab, setTab] = useState<'team' | 'mine'>(teamView ? 'team' : 'mine');
  const [mark, setMark] = useState<{ user_id?: number; type?: string; date?: string } | null>(null);
  const [report, setReport] = useState(false);
  const [dayKey, setDayKey] = useState(0);
  return (
    <Page>
      <PageHeader title="Attendance" crumbs={[{ label: user?.company?.name || 'Company' }, { label: 'Attendance' }]} lede={`Today, ${longDate(todayStr())}`}
        actions={<>
          {teamView && <Button icon="report" onClick={() => setReport(true)}>Monthly report</Button>}
          {can('attendance', 'edit') && <Button variant="primary" icon="calendarCheck" onClick={() => setMark({})} disabled={user?.readOnly}>Mark attendance</Button>}
        </>} />
      {me.error && <ErrorState message={me.error} onRetry={me.reload} />}
      {teamView && mustMark && (
        <Tabs value={tab} onChange={setTab} options={[{ value: 'team', label: ['admin', 'director', 'hr'].includes(user?.base || '') ? 'Company' : 'My team' }, { value: 'mine', label: 'My attendance' }]} />
      )}
      {(tab === 'mine' || !teamView) && me.data && <MyAttendance data={me.data} reload={me.reload} />}
      {teamView && tab === 'team' && (
        <>
          {!mustMark && me.data && <Banner tone="info">Admin and Director don’t mark attendance by default. Settings → Attendance policy controls which roles must mark.</Banner>}
          <DayView key={dayKey} onMark={setMark} />
        </>
      )}
      <MarkModal init={mark} onClose={() => setMark(null)} onDone={() => setDayKey((k) => k + 1)} />
      <ReportModal open={report} onClose={() => setReport(false)} />
    </Page>
  );
}

/* ------------------------------ My attendance ------------------------------ */
function MyAttendance({ data, reload }: { data: any; reload: () => void }) {
  const toast = useToast(); const { user } = useAuth();
  const p = data.policy; const today = data.today;
  const [month, setMonth] = useState(data.month);
  const cal = useFetch<any>('/attendance/me', { month }, []);
  const [pos, setPos] = useState<{ lat: number; lng: number; acc: number } | null>(null);
  const [geoErr, setGeoErr] = useState<string | null>(null); const [locating, setLocating] = useState(false);
  const [selfie, setSelfie] = useState<string | null>(null); const [cam, setCam] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [clock, setClock] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setClock(new Date()), 15000); return () => clearInterval(t); }, []);

  const locate = useCallback(() => {
    if (!navigator.geolocation) { setGeoErr('Location is not available in this browser'); return; }
    setLocating(true); setGeoErr(null);
    navigator.geolocation.getCurrentPosition(
      (x) => { setPos({ lat: x.coords.latitude, lng: x.coords.longitude, acc: Math.round(x.coords.accuracy) }); setLocating(false); },
      (e) => { setGeoErr(e.code === 1 ? 'Location permission denied — allow it in your browser to check in' : 'Could not get your location. Try again.'); setLocating(false); },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    );
  }, []);
  useEffect(() => { if (p.geo && !today?.check_out) locate(); }, [p.geo, today?.check_out, locate]);

  const dist = pos && p.office?.lat != null ? haversine(pos.lat, pos.lng, p.office.lat, p.office.lng) : null;
  const inside = dist === null ? null : dist <= p.geoFenceMeters;
  const checkedIn = !!today?.check_in; const checkedOut = !!today?.check_out;
  const blocked = today && ['On leave', 'Holiday', 'Week off'].includes(today.type) && !checkedIn;

  async function act() {
    setErr(null);
    if (!checkedIn) {
      if (p.geo && !pos) { setErr('Waiting for your location'); locate(); return; }
      if (p.selfie && !selfie) { setCam(true); return; }
    }
    setBusy(true);
    try {
      const body = { lat: pos?.lat, lng: pos?.lng, selfie };
      const r = await post(checkedIn ? '/attendance/check-out' : '/attendance/check-in', body);
      toast.success(checkedIn ? `Checked out · ${r.hours} h today` : r.late ? 'Checked in — marked late' : 'Checked in. Have a good day!');
      setSelfie(null); reload(); cal.reload();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }

  const hh = (() => { let h = clock.getHours(); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return `${h}:${String(clock.getMinutes()).padStart(2, '0')} ${ap}`; })();
  return (
    <div className="grid g12">
      <div className="col gap16">
        <section className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ background: 'var(--night-grad)', color: '#fff', padding: '20px 20px 26px' }}>
            <div className="row between">
              <div>
                <div style={{ fontSize: 13, color: '#C9C3F5' }}>{checkedOut ? 'Day complete' : checkedIn ? 'Checked in' : 'Not checked in yet'}</div>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: 34, fontWeight: 800, letterSpacing: -0.5 }}>{checkedIn ? time(today.check_in) : hh}</div>
                <div style={{ fontSize: 13, color: '#E4E8FF' }}>Shift {p.shiftStart} – {p.shiftEnd}{today?.late ? ' · marked late' : ''}</div>
              </div>
              <Avatar name={user?.name} src={selfie || today?.selfie || user?.photo} size={64} />
            </div>
          </div>
          <div className="col gap12" style={{ padding: 20 }}>
            {!p.mustMark ? <Banner tone="info">Your role doesn’t need to mark attendance.</Banner> : blocked ? <Banner tone="violet" icon="calendar">Today is marked as {today.type}.</Banner> : (
              <>
                {p.geo && (
                  <div className="row gap12" style={{ alignItems: 'flex-start' }}>
                    <span className="kpi-icon" style={inside === false && p.geoFence ? { background: '#FEE2E2', color: '#991B1B' } : { background: '#DCFCE7', color: '#166534' }}><Icon name="pin" size={18} /></span>
                    <div className="grow">
                      {locating ? <b>Finding your location…</b> : geoErr ? <b style={{ color: 'var(--danger)' }}>{geoErr}</b> : pos ? (
                        <><b>{p.geoFence ? (inside ? 'Inside office geo-fence' : 'Outside office geo-fence') : 'Location captured'}</b>
                          <div className="small muted">{p.office?.name}{dist !== null ? ` · ${dist < 1000 ? `${dist} m` : `${(dist / 1000).toFixed(1)} km`} away` : ''} · GPS accurate to {pos.acc} m</div></>
                      ) : <b>Location required</b>}
                    </div>
                    {!checkedOut && <Button size="sm" variant="ghost" icon="refresh" onClick={locate}>Refresh</Button>}
                  </div>
                )}
                {p.selfie && !checkedIn && (
                  <div className="row gap12">
                    <span className="kpi-icon" style={selfie ? { background: '#DCFCE7', color: '#166534' } : undefined}><Icon name="camera" size={18} /></span>
                    <div className="grow"><b>{selfie ? 'Selfie captured' : 'Selfie required'}</b><div className="small muted">Taken only at check-in, never tracked continuously</div></div>
                    <Button size="sm" variant="ghost" icon="camera" onClick={() => setCam(true)}>{selfie ? 'Retake' : 'Take selfie'}</Button>
                  </div>
                )}
                {err && <Banner tone="danger">{err}</Banner>}
                {checkedOut ? <Banner tone="ok">Checked out at {time(today.check_out)}. See you tomorrow!</Banner> : (
                  <Button variant="primary" block icon={checkedIn ? 'logout' : 'calendarCheck'} loading={busy} onClick={act} disabled={!!user?.impersonator || (!checkedIn && ((p.geo && !pos && !geoErr) || (p.geoFence && inside === false)))}>
                    {checkedIn ? `Check out · ${hh}` : `Check in · ${hh}`}
                  </Button>
                )}
                {user?.impersonator && <div className="small muted">Attendance can’t be marked while viewing as an employee.</div>}
              </>
            )}
          </div>
        </section>
        <Card title="This week">
          <div className="row wrap" style={{ gap: 8 }}>
            {data.week.map((d: any) => {
              const k = d.row ? (d.row.late && d.row.type === 'Present' ? 'Late' : d.row.type) : d.nonWorking || '—';
              const short: Record<string, string> = { Present: 'P', Late: 'Late', Absent: 'A', 'On leave': 'Leave', 'Half day': '½', 'Week off': 'Off', Holiday: 'Hol' };
              return (<div key={d.date} className="col center" style={{ gap: 4, flex: '0 0 auto', minWidth: 44, alignItems: 'center' }}>
                <span className="small muted">{WD[new Date(`${d.date}T00:00:00`).getDay()].slice(0, 3)}</span>
                <Pill color={k === '—' ? 'gray' : statusColor(k === 'Late' ? 'Due' : k)} dot={false}>{short[k] || '—'}</Pill></div>);
            })}
          </div>
        </Card>
      </div>
      <Card title="My attendance" sub={cal.data ? monthLabel(month) : undefined}>
        {!cal.data ? <Loading /> : (
          <div className="col gap16">
            <MonthCalendar month={month} onMonth={(m) => { setMonth(m); }} rows={cal.data.rows} holidays={cal.data.holidays} weekOffs={cal.data.weekOffs} />
            <AttendanceSummary s={cal.data.summary} />
          </div>
        )}
      </Card>
      <SelfieCapture open={cam} onClose={() => setCam(false)} onCaptured={(u) => setSelfie(u)} />
    </div>
  );
}

function haversine(a: number, b: number, c: number, d: number) {
  const R = 6371000; const r = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

/* ------------------------------ Team / company day ------------------------------ */
function DayView({ onMark }: { onMark: (x: { user_id: number; type?: string; date: string }) => void }) {
  const { meta } = useMeta(); const { user } = useAuth(); const toast = useToast();
  const [date, setDate] = useState(todayStr()); const [status, setStatus] = useState(''); const [mgr, setMgr] = useState(''); const [q, setQ] = useState('');
  const { data, error, loading, reload } = useFetch<any>('/attendance/day', { date, status, manager_id: mgr, q });
  const managers = (meta?.employees || []).filter((e) => ['manager', 'tl', 'director'].includes(e.base) && e.status === 'Active');
  const c = data?.counts || {};
  async function quick(uid: number, type: string) {
    try { await post('/attendance/mark', { user_id: uid, type, date }); toast.success(`Marked ${type}`); reload(); } catch (e: any) { toast.error(e.message); }
  }
  const verified = (r: any) => !r?.check_in ? '—' : [r.selfie && 'Selfie', r.lat != null && 'GPS'].filter(Boolean).join(' + ') || 'Manual';
  return (
    <>
      <div className="grid g4">
        <Kpi label="Present" value={c.Present ?? '—'} hint={`${c.Late || 0} late${c['Half day'] ? ` · ${c['Half day']} half day` : ''}`} icon="usercheck" tone="green" onClick={() => setStatus('Present')} />
        <Kpi label="Absent" value={c.Absent ?? '—'} hint={`${c['Not marked'] || 0} not marked`} icon="alert" tone="red" onClick={() => setStatus('Not marked')} />
        <Kpi label="On leave" value={c['On leave'] ?? '—'} hint="Approved" icon="calendar" onClick={() => setStatus('On leave')} />
        <Kpi label="Exempt" value={c.Exempt ?? '—'} hint="Admin, Director" icon="shield" tone="blue" />
      </div>
      <div className="row wrap" style={{ gap: 8 }}>
        <div className="row gap4">
          <button type="button" className="icon-btn lg" aria-label="Previous day" onClick={() => setDate(addDay(date, -1))}><Icon name="chevronLeft" size={16} /></button>
          <input className="input" type="date" value={date} max={todayStr()} onChange={(e) => e.target.value && setDate(e.target.value)} style={{ width: 160 }} aria-label="Date" />
          <button type="button" className="icon-btn lg" aria-label="Next day" disabled={date >= todayStr()} onClick={() => setDate(addDay(date, 1))}><Icon name="chevronRight" size={16} /></button>
        </div>
        {managers.length > 0 && user?.base !== 'tl' && <SelectInput aria-label="Team" value={mgr} onChange={(e) => setMgr(e.target.value)} placeholder="All teams" options={managers.map((m) => ({ value: m.id, label: `${m.name}’s team` }))} />}
        <SelectInput aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All statuses" options={['Present', 'Late', 'Absent', 'On leave', 'Half day', 'Not marked', 'Exempt']} />
        <SearchInput value={q} onChange={setQ} placeholder="Search employee" style={{ width: 220 }} />
      </div>
      {data?.nonWorking && <Banner tone="violet" icon="calendar">{longDate(date)} is a {data.nonWorking.toLowerCase()}.</Banner>}
      <div className="table-wrap">
        {loading && !data ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : !data.items.length ? <Empty icon="users" title="No one matches these filters" /> : (
          <table className="tbl">
            <thead><tr><th>Employee</th><th>Check-in</th><th>Check-out</th><th className="hide-mobile">Verified by</th><th className="hide-mobile">Location</th><th>Status</th><th className="hide-mobile">Marked by</th>{data.canMark && <th>Actions</th>}</tr></thead>
            <tbody>
              {data.items.map((i: any) => (
                <tr key={i.user.id}>
                  <td><Person name={i.user.name} sub={i.user.role} src={i.user.photo} to={`/employees/${i.user.id}`} /></td>
                  <td className="nowrap">{i.row?.check_in ? time(i.row.check_in) : '—'}</td>
                  <td className="nowrap">{i.row?.check_out ? time(i.row.check_out) : '—'}</td>
                  <td className="hide-mobile">{i.row?.selfie ? <a href={i.row.selfie} target="_blank" rel="noreferrer">{verified(i.row)}</a> : verified(i.row)}</td>
                  <td className="hide-mobile">{i.row?.location || '—'}</td>
                  <td><Pill color={i.status === 'Late' ? 'amber' : i.status === 'Not marked' || i.status === 'Exempt' ? 'gray' : statusColor(i.status)}>{i.status}</Pill></td>
                  <td className="hide-mobile">{!i.row ? '—' : i.row.marked_by === i.user.id ? 'Self' : i.row.marked_by_name || '—'}</td>
                  {data.canMark && (
                    <td className="actions">
                      {!i.exempt && !user?.readOnly && (i.status === 'Not marked' ? (
                        <div className="row gap4">
                          <Button size="sm" variant="secondary" onClick={() => quick(i.user.id, 'Present')} title="Present">P</Button>
                          <Button size="sm" variant="secondary" onClick={() => quick(i.user.id, 'Absent')} title="Absent">A</Button>
                          <Button size="sm" variant="secondary" onClick={() => quick(i.user.id, 'Half day')} title="Half day">½</Button>
                        </div>
                      ) : <Button size="sm" variant="ghost" icon="edit" onClick={() => onMark({ user_id: i.user.id, type: i.row?.type, date })}>Edit</Button>)}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {data?.canMark && <div className="small muted">Each entry you mark is logged as “marked by {user?.name}”.</div>}
    </>
  );
}
const addDay = (d: string, n: number) => { const x = new Date(`${d}T00:00:00`); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };

/* ------------------------------ Mark on behalf ------------------------------ */
function MarkModal({ init, onClose, onDone }: { init: { user_id?: number; type?: string; date?: string } | null; onClose: () => void; onDone: () => void }) {
  const { meta } = useMeta(); const toast = useToast();
  const [f, setF] = useState({ user_id: '', type: 'Present', date: todayStr(), check_in: '', check_out: '' });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (init) { setF({ user_id: init.user_id ? String(init.user_id) : '', type: init.type || 'Present', date: init.date || todayStr(), check_in: '', check_out: '' }); setErr(null); } }, [init]);
  const types = meta?.settings.attendanceTypes || ['Present', 'Absent', 'On leave', 'Half day', 'Week off', 'Holiday'];
  async function save() {
    if (!f.user_id) return setErr('Choose an employee');
    setBusy(true); setErr(null);
    try { await post('/attendance/mark', { ...f, user_id: Number(f.user_id) }); toast.success('Attendance saved'); onDone(); onClose(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  const timed = ['Present', 'Half day'].includes(f.type);
  return (
    <Modal open={!!init} onClose={onClose} title="Mark attendance" sub="For an employee who couldn’t mark it themselves" size="sm"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="check" loading={busy} onClick={save}>Save</Button></>}>
      <EmployeeSelect label="Employee" required value={f.user_id} onChange={(v) => setF({ ...f, user_id: v })} filter={(e) => !['admin', 'director'].includes(e.base)} />
      <div className="form-grid two">
        <TextInput label="Date" type="date" max={todayStr()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        <SelectInput label="Attendance" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} options={types} />
        {timed && <TextInput label="Check-in time" type="time" value={f.check_in} onChange={(e) => setF({ ...f, check_in: e.target.value })} hint="Blank = now / shift start" />}
        {timed && <TextInput label="Check-out time" type="time" value={f.check_out} onChange={(e) => setF({ ...f, check_out: e.target.value })} />}
      </div>
      {err && <Banner tone="danger">{err}</Banner>}
    </Modal>
  );
}

function ReportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast(); const [m, setM] = useState(thisMonth()); const [busy, setBusy] = useState(false);
  async function go() { setBusy(true); try { await download('/attendance/report', { month: m }, `attendance-${m}.csv`); onClose(); } catch (e: any) { toast.error(e.message); } finally { setBusy(false); } }
  return (
    <Modal open={open} onClose={onClose} title="Monthly attendance report" size="sm"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="download" loading={busy} onClick={go}>Download CSV</Button></>}>
      <div className="row between">
        <button type="button" className="icon-btn lg" aria-label="Previous month" onClick={() => setM(shiftMonth(m, -1))}><Icon name="chevronLeft" size={16} /></button>
        <b style={{ fontFamily: 'var(--font-display)', fontSize: 18 }}>{monthLabel(m)}</b>
        <button type="button" className="icon-btn lg" aria-label="Next month" disabled={m >= thisMonth()} onClick={() => setM(shiftMonth(m, 1))}><Icon name="chevronRight" size={16} /></button>
      </div>
      <div className="small muted">One row per employee, one column per day (P, A, L, HD, WO, H; * = late), with totals. Respects your team scope.</div>
    </Modal>
  );
}
