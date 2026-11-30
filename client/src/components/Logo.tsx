// Placeholder logo from the design system (swap the mark when the final logo is ready).
import { useId } from 'react';
export function Logo({ size = 34, light = true, text = true }: { size?: number; light?: boolean; text?: boolean }) {
  const id = useId().replace(/:/g, '');
  return (
    <div className="row" style={{ gap: 10 }}>
      <svg viewBox="0 0 40 40" width={size} height={size} aria-hidden style={{ flexShrink: 0 }}>
        <defs><linearGradient id={`lg${id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#2448F0" /><stop offset="1" stopColor="#7C4DF2" /></linearGradient></defs>
        <rect width="40" height="40" rx="11" fill={`url(#lg${id})`} />
        <path d="M9 21 20 11l11 10M13 18v11h14V18" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="20" cy="23" r="3" fill="#C7D0FF" />
      </svg>
      {text && (
        <div style={{ fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: size * 0.5, letterSpacing: -0.2, color: light ? '#fff' : 'var(--ink)', whiteSpace: 'nowrap' }}>
          Real eState <span style={{ fontFamily: 'var(--font-accent)', fontWeight: 700, fontSize: size * 0.65, color: light ? '#C4B5FD' : 'var(--primary)' }}>Guru</span>
        </div>
      )}
    </div>
  );
}
