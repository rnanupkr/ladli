import { useId } from "react";

export function LogoMark({ size = 36 }: { size?: number }) {
  // Every logo needs its own gradient id: when the first one sits in a hidden (display:none) sidebar, the others would paint nothing.
  const gid = "lg" + useId().replace(/\W/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="shrink-0">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2e9fff" />
          <stop offset="1" stopColor="#08c4ad" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={`url(#${gid})`} />
      <path d="M32 10c8 11 14 18 14 26a14 14 0 0 1-28 0c0-8 6-15 14-26z" fill="#fff" />
      <path d="M25 38a7 7 0 0 0 7 7" stroke="#1580f5" strokeWidth="3" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ light = false, compact = false }: { light?: boolean; compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark size={compact ? 30 : 38} />
      <span className="leading-none">
        <span className={`block text-base font-extrabold tracking-wide ${light ? "text-white" : "text-brand-900"}`}>LAADLI</span>
        <span className={`block text-xs font-semibold tracking-[0.2em] ${light ? "text-aqua-200" : "text-aqua-600"}`}>ENTERPRISES</span>
      </span>
    </span>
  );
}
