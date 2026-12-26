import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { ShowroomEngine, ViewMode } from '../three/ShowroomEngine';
import type { Car } from '../lib/types';
import { ErrorBoundary } from './ErrorBoundary';
import { Icon } from './Icon';
import { Joystick } from './Joystick';
import { FlatShowroom } from './FlatShowroom';

const Showroom3D = lazy(() => import('./Showroom3D'));

interface Props {
  cars: Car[];
  paused: boolean;
  /** Set when a car should be brought into view (new car, "See in showroom"). */
  focusId: string | null;
  onOpen: (id: string) => void;
  onSettings: () => void;
  onScan: () => void;
}

const MODES: [ViewMode, string][] = [
  ['focus', 'Focus'],
  ['walk', 'Walk'],
  ['overview', 'Overview'],
];

export function Showroom(props: Props) {
  const { cars, paused, focusId, onOpen, onSettings, onScan } = props;
  const engine = useRef<ShowroomEngine | null>(null);
  const [mode, setMode] = useState<ViewMode>('focus');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (ready && focusId) engine.current?.setActive(focusId);
  }, [ready, focusId, cars.length]);

  const active = cars.find((c) => c.id === activeId);
  const position = cars.findIndex((c) => c.id === activeId) + 1;

  return (
    <ErrorBoundary fallback={<FlatShowroom cars={cars} focusId={focusId} onOpen={onOpen} onSettings={onSettings} onScan={onScan} />}>
      <Suspense fallback={<p className="grid h-full place-items-center font-display text-2xl text-muted">Turning on the lights…</p>}>
        <Showroom3D
          cars={cars}
          paused={paused}
          engineRef={engine}
          onReady={() => setReady(true)}
          onActive={setActiveId}
          onMode={setMode}
          onOpen={onOpen}
        />
      </Suspense>

      <header className="pointer-events-none absolute inset-x-0 top-0 pt-safe">
        <div className="px-safe flex items-center gap-2 pt-3">
          <div role="group" aria-label="Camera" className="pointer-events-auto flex flex-1 rounded-xl border border-line bg-panel/85 p-1">
            {MODES.map(([value, label]) => (
              <button key={value} aria-pressed={mode === value} disabled={!cars.length} onClick={() => engine.current?.setMode(value)} className={`min-h-11 flex-1 rounded-lg font-bold ${mode === value ? 'bg-ink text-asphalt' : 'text-muted'}`}>
                {label}
              </button>
            ))}
          </div>
          <button onClick={onSettings} aria-label="Settings" className="pointer-events-auto grid size-13 place-items-center rounded-xl border border-line bg-panel/85">
            <Icon name="gear" />
          </button>
        </div>
      </header>

      {!cars.length && <EmptyGarage onScan={onScan} />}

      {mode === 'walk' && cars.length > 0 && <Joystick onMove={(x, y) => engine.current?.setMove(x, y)} />}

      {active && mode !== 'overview' && (
        <div className={`pointer-events-none absolute inset-x-0 bottom-3 flex items-stretch gap-2 px-3 ${mode === 'walk' ? 'pl-44' : ''}`}>
          {mode === 'focus' && <Arrow side="left" onClick={() => engine.current?.step(-1)} />}
          <button onClick={() => onOpen(active.id)} className="pointer-events-auto min-w-0 flex-1 rounded-2xl border border-line bg-panel/90 px-3 py-2.5 text-center">
            <span className="block truncate font-display text-xl leading-tight">{active.name}</span>
            <span className="block text-[0.95rem] text-muted">
              {mode === 'focus' ? `Car ${position} of ${cars.length}. Tap for stats` : 'Tap for stats'}
            </span>
          </button>
          {mode === 'focus' && <Arrow side="right" onClick={() => engine.current?.step(1)} />}
        </div>
      )}
      {mode === 'overview' && cars.length > 0 && (
        <p className="pointer-events-none absolute inset-x-0 bottom-4 text-center font-bold">Tap a car to drive up to it</p>
      )}
    </ErrorBoundary>
  );
}

function Arrow({ side, onClick }: { side: 'left' | 'right'; onClick: () => void }) {
  return (
    <button onClick={onClick} aria-label={side === 'left' ? 'Previous car' : 'Next car'} className="track-slab pointer-events-auto grid w-14 shrink-0 place-items-center rounded-2xl active:scale-95">
      <Icon name={side} size={30} />
    </button>
  );
}

export function EmptyGarage({ onScan }: { onScan: () => void }) {
  return (
    <div className="absolute inset-x-6 bottom-10 grid justify-items-center gap-3 text-center">
      <p className="font-display text-3xl">Your garage is empty</p>
      <p className="text-muted">Scan your first car to park it here.</p>
      <button className="btn track-slab" onClick={onScan}>
        <Icon name="camera" /> Scan a car
      </button>
    </div>
  );
}
