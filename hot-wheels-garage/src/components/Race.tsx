import { useCallback, useEffect, useRef, useState } from 'react';
import { playBlip, playFanfare, playRev, playSlam, playWhoosh, startMotor, stopSounds, unlockAudio } from '../lib/audio';
import { loadBestTimes, saveBestTime } from '../lib/db';
import { carImage } from '../lib/images';
import { useOverlay } from '../lib/overlays';
import type { Car, RoomStyle } from '../lib/types';
import { LAPS, LoopEngine, type RaceHud, type RaceNews } from '../three/LoopEngine';
import { Icon } from './Icon';

interface Props {
  car: Car;
  cars: Car[];
  room: RoomStyle;
  onClose: () => void;
}

const pick = (cars: Car[], not: (string | undefined)[]) => {
  const free = cars.filter((c) => !not.includes(c.id));
  return free[Math.floor(Math.random() * free.length)] ?? null;
};
const clock = (s: number) => `${s.toFixed(1)} s`;

/** Three laps against another car from the garage. Boost to clear the loop. */
export default function Race({ car, cars, room, onClose }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<LoopEngine | null>(null);
  const motor = useRef<ReturnType<typeof startMotor> | null>(null);
  const latestHud = useRef<RaceHud | null>(null);
  const [rival, setRival] = useState(() => pick(cars, [car.id]));
  const [ready, setReady] = useState(false);
  const [hud, setHud] = useState<RaceHud | null>(null);
  const [message, setMessage] = useState('');
  const [holding, setHolding] = useState(false);
  const [best, setBest] = useState<number | null>(null);
  const [record, setRecord] = useState(false);
  const [, setFatal] = useState();
  useOverlay(onClose);

  const quiet = useCallback(() => {
    motor.current?.stop();
    motor.current = null;
  }, []);

  useEffect(() => {
    loadBestTimes().then((all) => setBest(all[car.id] ?? null), () => null);
  }, [car.id]);

  const news = useRef<(n: RaceNews) => void>(() => {});
  const messageTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const say = (text: string, ms = 1600) => {
    clearTimeout(messageTimer.current);
    setMessage(text);
    messageTimer.current = setTimeout(() => setMessage(''), ms);
  };
  news.current = (n) => {
    if (n === 'count') playBlip(0);
    if (n === 'go') {
      playBlip(4);
      quiet();
      motor.current = startMotor();
      say('GO!', 900);
    }
    if (n === 'loop') {
      playWhoosh();
      say('Loop!', 900);
    }
    if (n === 'fall') {
      playSlam();
      say('Too slow! Hold BOOST before the loop', 2600);
    }
    if (n === 'lap') playBlip(2);
  };

  // Each pair of cars gets its own track
  useEffect(() => {
    const canvas = document.createElement('canvas');
    canvas.className = 'block h-full w-full touch-none';
    host.current!.append(canvas);
    setReady(false);
    let gone = false;
    // Throws without WebGL; the error boundary around the race catches it
    const track = new LoopEngine(canvas, 'race', room, car, rival, {
      onHud: (h) => {
        latestHud.current = h;
        setHud(h);
        motor.current?.set(h.speed, h.boosting);
      },
      onNews: (n) => news.current(n),
      onFatal: (err) =>
        setFatal(() => {
          throw err;
        }),
    });
    engine.current = track;
    void track.ready.then(() => gone || setReady(true));
    return () => {
      gone = true;
      quiet();
      track.dispose();
      canvas.remove();
      engine.current = null;
    };
    // The cars are fixed once the race is open: a model that finishes building
    // meanwhile must not restart it.
  }, [car.id, rival?.id, room, quiet]); // eslint-disable-line

  useEffect(
    () => () => {
      clearTimeout(messageTimer.current);
      stopSounds();
    },
    [],
  );

  const phase = hud?.phase ?? 'grid';
  const finalTime = phase === 'done' ? hud!.time : null;

  useEffect(() => {
    if (finalTime === null) return;
    setMessage('');
    setHolding(false);
    quiet();
    if (hud!.place === 1) playFanfare();
    else playSlam();
    if (best === null || finalTime < best) {
      setRecord(best !== null);
      setBest(finalTime);
      void saveBestTime(car.id, finalTime).catch(console.error);
    }
  }, [finalTime]); // eslint-disable-line

  const start = () => {
    unlockAudio();
    playRev();
    setRecord(false);
    engine.current?.start();
  };
  const boost = useCallback((on: boolean) => {
    engine.current?.setBoost(on);
    setHolding(on);
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const phase = latestHud.current?.phase;
      if (e.code !== 'Space' || (phase !== 'racing' && phase !== 'count')) return;
      e.preventDefault();
      if (!e.repeat) boost(e.type === 'keydown');
    };
    // Leaving the app must not leave a motor running or a button stuck
    const hide = () => {
      boost(false);
      if (document.hidden) quiet();
      else if (latestHud.current?.phase === 'racing') motor.current = startMotor();
    };
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [boost, quiet]);

  const live = phase === 'racing' || phase === 'count';
  const fuel = Math.round((hud?.fuel ?? 1) * 100);

  return (
    <div role="dialog" aria-modal="true" aria-label="Race" className="fixed inset-0 z-50 overflow-hidden bg-asphalt select-none [-webkit-touch-callout:none]">
      <div ref={host} className="absolute inset-0" />

      <div className="pointer-events-none absolute inset-x-0 top-0 pt-safe">
        <div className="flex items-center gap-2 px-3 pt-3">
          {live && hud && (
            <div className="flex flex-1 items-center justify-between rounded-2xl bg-panel/90 px-4 py-2 font-display text-xl">
              <span>
                Lap {hud.lap}/{LAPS}
              </span>
              <span className={hud.place === 1 ? 'text-sun' : ''}>{hud.place === 1 ? '1st' : '2nd'}</span>
              <span className="tabular-nums">{clock(hud.time)}</span>
            </div>
          )}
          <button onClick={onClose} aria-label="Leave the race" className="pointer-events-auto ml-auto grid size-13 shrink-0 place-items-center rounded-full bg-panel/90">
            <Icon name="close" size={26} />
          </button>
        </div>
      </div>

      <p role="status" className="pointer-events-none absolute inset-x-0 top-[21%] px-6 text-center font-display text-5xl leading-tight [text-shadow:0_4px_0_#000,0_0_30px_#000]">
        {phase === 'count' ? hud!.count : message}
      </p>

      {live && (
        <div className="absolute inset-x-0 bottom-0 grid justify-items-center gap-3 px-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
          <div className="h-5 w-full max-w-sm overflow-hidden rounded-full border-2 border-panel bg-asphalt/80" role="img" aria-label={`Boost left: ${fuel}%`}>
            <div className={`h-full rounded-full ${hud?.empty ? 'bg-danger' : 'bg-sun'}`} style={{ width: `${fuel}%` }} />
          </div>
          <button
            className={`track-slab flex h-24 w-full max-w-sm touch-none items-center justify-center gap-2 rounded-3xl font-display text-4xl ${holding ? 'scale-95 brightness-125' : ''}`}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              boost(true);
            }}
            onPointerUp={() => boost(false)}
            onPointerCancel={() => boost(false)}
            onLostPointerCapture={() => boost(false)}
            onContextMenu={(e) => e.preventDefault()}
          >
            <Icon name="bolt" size={34} /> {hud?.empty ? 'Charging' : 'BOOST'}
          </button>
        </div>
      )}

      {phase === 'grid' && (
        <Panel>
          <div className="grid w-full grid-cols-[1fr_auto_1fr] items-center gap-3">
            <Racer car={car} label="You" />
            <span className="font-display text-2xl text-muted">vs</span>
            <Racer car={rival ?? car} label="Rival" />
          </div>
          <p className="leading-snug">Hold BOOST on the yellow arrows to get through the loop. Too slow and you fall off! Let go to charge it again.</p>
          <button className="btn track-slab min-h-16 w-full font-display text-2xl font-normal" disabled={!ready} onClick={start}>
            {ready ? 'Start race' : 'Building the track…'}
          </button>
          {cars.length > 2 && (
            <button className="btn btn-quiet w-full" disabled={!ready} onClick={() => setRival(pick(cars, [car.id, rival?.id]))}>
              Other rival
            </button>
          )}
        </Panel>
      )}

      {phase === 'done' && (
        <Panel>
          <p className="font-display text-4xl leading-tight">{hud!.place === 1 ? 'You win!' : 'So close!'}</p>
          <p className="text-xl">
            {car.name}: <strong className="tabular-nums">{clock(hud!.time)}</strong>
          </p>
          <p className={record ? 'font-bold text-sun' : 'text-muted'}>{record ? 'New best time!' : best !== null ? `Best time: ${clock(best)}` : ''}</p>
          <button className="btn track-slab min-h-16 w-full font-display text-2xl font-normal" onClick={start}>
            <Icon name="replay" /> Race again
          </button>
          <button className="btn btn-quiet w-full" onClick={onClose}>
            Back to the garage
          </button>
        </Panel>
      )}
    </div>
  );
}

function Panel({ children }: { children: React.ReactNode }) {
  return (
    <div className="absolute inset-x-0 bottom-0 flex justify-center px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] [animation:sheet-up_.28s_cubic-bezier(.2,.9,.3,1)]">
      <div className="grid w-full max-w-md justify-items-center gap-3 rounded-3xl bg-panel/95 p-5 text-center">{children}</div>
    </div>
  );
}

function Racer({ car, label }: { car: Car; label: string }) {
  return (
    <div className="min-w-0">
      <img src={carImage(car)} alt="" className="aspect-[4/3] w-full rounded-xl object-cover" />
      <p className="mt-1 text-[0.95rem] text-muted">{label}</p>
      <p className="truncate font-display text-lg leading-tight">{car.name}</p>
    </div>
  );
}
