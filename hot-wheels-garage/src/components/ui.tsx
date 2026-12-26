import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useOverlay } from '../lib/overlays';
import { RARITY_COLORS, type CarStats, type Rarity } from '../lib/types';
import { Icon } from './Icon';

/** Bottom sheet on phones, centred card on bigger screens. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useOverlay(onClose);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () => before?.focus?.();
  }, []);
  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/60 [animation:fade-in_.2s] sm:items-center" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-panel outline-none [animation:sheet-up_.28s_cubic-bezier(.2,.9,.3,1)] sm:rounded-3xl">
        <div className="track-slab h-3 shrink-0" />
        <div className="flex shrink-0 items-center gap-3 py-2 pr-2 pl-5">
          <h2 className="min-w-0 flex-1 font-display text-2xl leading-tight break-words">{title}</h2>
          <button className="grid size-12 shrink-0 place-items-center rounded-full" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        <div className="overflow-y-auto overscroll-contain px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">{children}</div>
      </div>
    </div>
  );
}

export function RarityBadge({ rarity }: { rarity: Rarity }) {
  return (
    <span className="inline-block rounded-md px-2 py-0.5 text-[0.95rem] font-bold whitespace-nowrap text-asphalt" style={{ background: RARITY_COLORS[rarity] }}>
      {rarity}
    </span>
  );
}

export const STATS: [keyof CarStats, string][] = [
  ['speed', 'Speed'],
  ['style', 'Style'],
  ['stunt', 'Stunt'],
];

export function StatBars({ stats, delay }: { stats: CarStats; delay?: number }) {
  return (
    <div className="grid gap-3">
      {STATS.map(([key, label], i) => (
        <div key={key} className="grid grid-cols-[3.6rem_1fr_2.4rem] items-center gap-3">
          <span className="font-bold">{label}</span>
          <div className="h-5 overflow-hidden rounded-md bg-asphalt/80">
            <div className="track-slab h-full rounded-md" style={{ width: `${stats[key]}%`, animation: `reel-fill .8s ${(delay ?? 0.1) + i * 0.45}s cubic-bezier(.2,.8,.3,1) backwards` }} />
          </div>
          <span className="text-right font-display text-2xl leading-none">{stats[key]}</span>
        </div>
      ))}
    </div>
  );
}

/** Asks once more before doing something that cannot be undone. */
export function ConfirmButton({ label, confirmLabel, onConfirm, className = '' }: { label: ReactNode; confirmLabel: string; onConfirm: () => void; className?: string }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button className={`btn ${armed ? 'bg-danger text-asphalt' : 'btn-quiet text-danger'} ${className}`} onClick={() => (armed ? onConfirm() : setArmed(true))}>
      {armed ? confirmLabel : label}
    </button>
  );
}

export function Toggle({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex w-full items-center gap-4 py-2.5 text-left">
      <span className="flex-1">
        <span className="block font-bold">{label}</span>
        {hint && <span className="block text-[0.95rem] text-muted">{hint}</span>}
      </span>
      <span className={`relative h-8 w-14 shrink-0 rounded-full transition-colors ${on ? 'bg-track' : 'bg-line'}`}>
        <span className={`absolute top-1 left-1 size-6 rounded-full bg-ink transition-transform ${on ? 'translate-x-6' : ''}`} />
      </span>
    </button>
  );
}
