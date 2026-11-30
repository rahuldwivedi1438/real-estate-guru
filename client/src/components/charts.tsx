// Lightweight SVG charts in the design's palette (royal blue → violet). No chart library needed.
import { useState, type ReactNode } from 'react';

export const CHART_COLORS = ['#6A3BF0', '#2448F0', '#A9B6F5', '#16A34A', '#D97706', '#DC2626', '#0E7490', '#9D174D'];

/** Area/line chart. data: [{ label, value }] */
export function AreaChart({ data, height = 220, format = (v: number) => v.toLocaleString('en-IN'), color = '#6A3BF0' }: { data: { label: string; value: number }[]; height?: number; format?: (v: number) => string; color?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640; const H = height; const pad = { l: 44, r: 12, t: 12, b: 28 };
  const max = Math.max(1, ...data.map((d) => d.value)) * 1.1;
  const x = (i: number) => pad.l + (data.length <= 1 ? 0 : (i * (W - pad.l - pad.r)) / (data.length - 1));
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const line = data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(' ');
  const area = data.length ? `${line} L${x(data.length - 1)},${H - pad.b} L${x(0)},${H - pad.b} Z` : '';
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => max * f);
  const every = Math.ceil(data.length / 8);
  const gid = `ag${color.replace('#', '')}`;
  return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label="Trend chart" preserveAspectRatio="none" onMouseLeave={() => setHover(null)}>
        <defs><linearGradient id={gid} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={color} stopOpacity="0.28" /><stop offset="1" stopColor={color} stopOpacity="0.02" /></linearGradient></defs>
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#ECEAF8" />
            <text x={pad.l - 8} y={y(t) + 4} fontSize="11" fill="#6B7086" textAnchor="end">{format(Math.round(t))}</text>
          </g>
        ))}
        <path d={area} fill={`url(#${gid})`} />
        <path d={line} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" />
        {data.map((d, i) => (
          <g key={i}>
            {i % every === 0 && <text x={x(i)} y={H - 8} fontSize="11" fill="#6B7086" textAnchor="middle">{d.label}</text>}
            <rect x={x(i) - (W / data.length) / 2} y={pad.t} width={W / Math.max(1, data.length)} height={H - pad.t - pad.b} fill="transparent" onMouseEnter={() => setHover(i)} />
            {hover === i && <circle cx={x(i)} cy={y(d.value)} r="5" fill="#fff" stroke={color} strokeWidth="2.5" />}
          </g>
        ))}
      </svg>
      {hover !== null && data[hover] && (
        <div style={{ position: 'absolute', top: 0, left: `${(x(hover) / W) * 100}%`, transform: 'translateX(-50%)', background: '#0F0D2E', color: '#fff', fontSize: 12, padding: '4px 8px', borderRadius: 6, pointerEvents: 'none', whiteSpace: 'nowrap' }}>
          {data[hover].label}: <b>{format(data[hover].value)}</b>
        </div>
      )}
    </div>
  );
}

/** Vertical bars. */
export function BarChart({ data, height = 200, format = (v: number) => v.toLocaleString('en-IN'), color = '#6A3BF0' }: { data: { label: string; value: number; color?: string }[]; height?: number; format?: (v: number) => string; color?: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height, paddingTop: 18 }} role="img" aria-label="Bar chart">
      {data.map((d, i) => (
        <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, height: '100%', justifyContent: 'flex-end', minWidth: 0 }} title={`${d.label}: ${format(d.value)}`}>
          <span style={{ fontSize: 11, fontWeight: 700, color: '#4B5065' }}>{format(d.value)}</span>
          <div style={{ width: '100%', maxWidth: 44, height: `${Math.max(2, (d.value / max) * 100)}%`, background: d.color || color, borderRadius: '8px 8px 3px 3px' }} />
          <span style={{ fontSize: 11, color: '#6B7086', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>{d.label}</span>
        </div>
      ))}
    </div>
  );
}

/** Donut with legend. */
export function Donut({ data, size = 160, center }: { data: { label: string; value: number; color?: string }[]; size?: number; center?: ReactNode }) {
  const total = data.reduce((a, d) => a + d.value, 0) || 1;
  const r = 60; const c = 2 * Math.PI * r; let acc = 0;
  return (
    <div className="row gap16 wrap" style={{ alignItems: 'center' }}>
      <div style={{ position: 'relative', width: size, height: size }}>
        <svg viewBox="0 0 160 160" width={size} height={size} role="img" aria-label="Breakdown">
          <circle cx="80" cy="80" r={r} fill="none" stroke="#EEF1F6" strokeWidth="22" />
          {data.map((d, i) => {
            const len = (d.value / total) * c; const off = acc; acc += len;
            return <circle key={i} cx="80" cy="80" r={r} fill="none" stroke={d.color || CHART_COLORS[i % CHART_COLORS.length]} strokeWidth="22" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-off} transform="rotate(-90 80 80)" />;
          })}
        </svg>
        {center && <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', textAlign: 'center' }}>{center}</div>}
      </div>
      <div className="col gap4" style={{ minWidth: 140, flex: 1 }}>
        {data.map((d, i) => (
          <div key={i} className="row between small" style={{ gap: 12 }}>
            <span className="row gap4"><i style={{ width: 10, height: 10, borderRadius: 3, background: d.color || CHART_COLORS[i % CHART_COLORS.length], display: 'inline-block' }} />{d.label}</span>
            <b className="num">{d.value.toLocaleString('en-IN')}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Horizontal bar list (funnel, sources, expense types). */
export function HBars({ data, format = (v: number) => v.toLocaleString('en-IN'), onClick }: { data: { label: string; value: number; color?: string }[]; format?: (v: number) => string; onClick?: (label: string) => void }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="col gap4">
      {data.map((d, i) => (
        <div key={i} className="hbar" style={onClick ? { cursor: 'pointer' } : undefined} onClick={() => onClick?.(d.label)}>
          <span className="slate" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.label}</span>
          <div className="track"><div style={{ width: `${(d.value / max) * 100}%`, background: d.color || CHART_COLORS[i % 3] }} /></div>
          <b className="num" style={{ minWidth: 56, textAlign: 'right' }}>{format(d.value)}</b>
        </div>
      ))}
    </div>
  );
}
