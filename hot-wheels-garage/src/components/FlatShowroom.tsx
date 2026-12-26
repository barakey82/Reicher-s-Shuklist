import { useEffect, useRef } from 'react';
import { blobUrl, glowColor } from '../lib/images';
import type { Car } from '../lib/types';
import { Icon } from './Icon';
import { EmptyGarage } from './Showroom';

interface Props {
  cars: Car[];
  focusId: string | null;
  onOpen: (id: string) => void;
  onSettings: () => void;
  onScan: () => void;
}

/** The showroom for phones without WebGL: swipe along a row of lit pedestals. */
export function FlatShowroom({ cars, focusId, onOpen, onSettings, onScan }: Props) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusId) row.current?.querySelector(`[data-id="${CSS.escape(focusId)}"]`)?.scrollIntoView({ inline: 'center' });
  }, [focusId, cars.length]);
  const slide = (dir: number) => row.current?.scrollBy({ left: dir * row.current.clientWidth * 0.8, behavior: 'smooth' });

  return (
    <div className="absolute inset-0 flex flex-col bg-[linear-gradient(#090c13,#141a28_62%,#0d111b_62%,#090c13)] pt-safe">
      <header className="px-safe flex items-center pt-3">
        <h1 className="flex-1 font-display text-2xl">Virtual Garage</h1>
        <button onClick={onSettings} aria-label="Settings" className="grid size-13 place-items-center rounded-xl border border-line bg-panel">
          <Icon name="gear" />
        </button>
      </header>
      {cars.length ? (
        <>
          <div ref={row} className="flex flex-1 snap-x snap-mandatory items-center gap-6 overflow-x-auto px-[10vw]">
            {cars.map((car) => {
              const glow = glowColor(car.colorHex);
              return (
                <button key={car.id} data-id={car.id} onClick={() => onOpen(car.id)} className="grid w-[min(76vw,340px)] shrink-0 snap-center justify-items-center">
                  <span className="w-full overflow-hidden rounded-xl border-4 bg-panel" style={{ borderColor: glow, boxShadow: `0 0 34px ${glow}66` }}>
                    <img src={blobUrl(car.photo)} alt="" className="aspect-[4/3] w-full object-cover" />
                    <span className="block px-3 pt-2 font-display text-2xl leading-tight">{car.name}</span>
                    <span className="block pb-3 text-muted">{[car.year, car.rarity].filter(Boolean).join(', ')}</span>
                  </span>
                  <span className="mt-5 h-9 w-4/5 rounded-[50%] border-2 bg-raised" style={{ borderColor: glow, boxShadow: `0 6px 40px ${glow}` }} />
                </button>
              );
            })}
          </div>
          <div className="flex justify-center gap-4 pb-4">
            <button className="btn track-slab w-20" aria-label="Previous car" onClick={() => slide(-1)}>
              <Icon name="left" />
            </button>
            <button className="btn track-slab w-20" aria-label="Next car" onClick={() => slide(1)}>
              <Icon name="right" />
            </button>
          </div>
        </>
      ) : (
        <EmptyGarage onScan={onScan} />
      )}
    </div>
  );
}
