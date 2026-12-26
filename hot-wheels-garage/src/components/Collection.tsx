import { useMemo, useState } from 'react';
import { blobUrl, glowColor } from '../lib/images';
import { RARITIES, type Car, type Rarity } from '../lib/types';
import { Icon } from './Icon';
import { ConfirmButton, RarityBadge } from './ui';

interface Props {
  cars: Car[];
  starters: Car[];
  onOpen: (id: string) => void;
  onSettings: () => void;
  onScan: () => void;
  onRemoveStarters: () => void;
}

export function Collection({ cars, starters, onOpen, onSettings, onScan, onRemoveStarters }: Props) {
  const [search, setSearch] = useState('');
  const [rarity, setRarity] = useState<Rarity | null>(null);

  const shown = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return cars
      .filter((c) => !rarity || c.rarity === rarity)
      .filter((c) => {
        const text = `${c.name} ${c.year} ${c.series} ${c.rarity}`.toLowerCase();
        return words.every((w) => text.includes(w));
      })
      .reverse(); // newest first
  }, [cars, search, rarity]);

  const chips = RARITIES.map((r) => [r, cars.filter((c) => c.rarity === r).length] as const).filter(([r, n]) => n > 0 || r === rarity);

  return (
    <div className="absolute inset-0 overflow-y-auto overscroll-contain pt-safe">
      <header className="px-safe flex items-center gap-3 pt-3">
        <h1 className="flex-1 font-display text-3xl">My Collection</h1>
        <span className="track-slab rounded-lg px-3 py-1.5 font-display text-xl" aria-label={`${cars.length} cars`}>
          {cars.length} {cars.length === 1 ? 'car' : 'cars'}
        </span>
        <button onClick={onSettings} aria-label="Settings" className="grid size-13 place-items-center rounded-xl border border-line bg-panel">
          <Icon name="gear" />
        </button>
      </header>

      <div className="sticky top-0 z-10 bg-asphalt pt-3 pb-2">
        <div className="px-safe">
          <label className="relative block">
            <span className="absolute top-3 left-3 text-muted">
              <Icon name="search" />
            </span>
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search your cars" aria-label="Search your cars" className="field pl-11" />
          </label>
        </div>
        <div className="px-safe mt-2 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]" role="group" aria-label="Filter by rarity">
          <Chip on={!rarity} onClick={() => setRarity(null)} label="All" count={cars.length} />
          {chips.map(([r, n]) => (
            <Chip key={r} on={rarity === r} onClick={() => setRarity(rarity === r ? null : r)} label={r} count={n} />
          ))}
        </div>
      </div>

      <div className="px-safe pb-6">
        {starters.length > 0 && starters.length < cars.length && (
          <div className="mb-4 flex items-center gap-3 rounded-2xl border border-line bg-panel p-3">
            <p className="flex-1 leading-snug">You have your own cars now. Send the starter cars home?</p>
            <ConfirmButton label="Remove" confirmLabel="Sure?" onConfirm={onRemoveStarters} />
          </div>
        )}
        {shown.length ? (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {shown.map((car) => (
              <li key={car.id}>
                <button onClick={() => onOpen(car.id)} className="flex h-full w-full flex-col overflow-hidden rounded-2xl bg-panel text-left active:scale-[.98]">
                  <img src={blobUrl(car.photo)} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" />
                  <span className="h-1.5 w-full shrink-0" style={{ background: glowColor(car.colorHex) }} />
                  <span className="flex flex-1 flex-col gap-1.5 p-3">
                    <span className="line-clamp-2 font-display text-lg leading-tight break-words">{car.name}</span>
                    <span className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1">
                      <RarityBadge rarity={car.rarity} />
                      <span className="text-muted">{car.year}</span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="grid justify-items-center gap-3 py-16 text-center">
            <p className="font-display text-2xl">{cars.length ? 'No cars match that' : 'Your garage is empty'}</p>
            {cars.length ? (
              <button className="btn btn-quiet" onClick={() => (setSearch(''), setRarity(null))}>
                Show all cars
              </button>
            ) : (
              <button className="btn track-slab" onClick={onScan}>
                <Icon name="camera" /> Scan a car
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Chip({ on, label, count, onClick }: { on: boolean; label: string; count: number; onClick: () => void }) {
  return (
    <button aria-pressed={on} onClick={onClick} className={`min-h-11 shrink-0 rounded-full border px-4 font-bold whitespace-nowrap ${on ? 'border-ink bg-ink text-asphalt' : 'border-line bg-panel'}`}>
      {label} <span className={on ? '' : 'text-muted'}>{count}</span>
    </button>
  );
}
