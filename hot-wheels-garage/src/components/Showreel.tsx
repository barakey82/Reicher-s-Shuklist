import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from 'react';
import { playBlip, playFanfare, playRev, playSlam, playWhoosh, speak, stopSounds } from '../lib/audio';
import { getVideo } from '../lib/db';
import { blobUrl, carImage, glowColor } from '../lib/images';
import { useOverlay } from '../lib/overlays';
import type { Car, RoomStyle } from '../lib/types';
import { ErrorBoundary } from './ErrorBoundary';
import { Icon } from './Icon';
import { RarityBadge, StatBars } from './ui';

const Stage3D = lazy(() => import('./Stage3D'));

interface Props {
  car: Car;
  room: RoomStyle;
  /** Just scanned: celebrate. */
  fresh: boolean;
  sound: boolean;
  onSound: (on: boolean) => void;
  onClose: () => void;
}

const SCENES = [3800, 5600, 4600]; // milliseconds
const PATIENCE = 8000; // then the show goes on without 3D
const END = SCENES.length;

export function Showreel({ car: given, room, fresh, sound, onSound, onClose }: Props) {
  const [car] = useState(given); // a model finishing mid-show must not restart it
  const [stage, setStage] = useState<'loading' | '3d' | 'flat'>('loading');
  const [scene, setScene] = useState(0);
  const [run, setRun] = useState(0); // bumping this restarts every animation
  const [clip, setClip] = useState<Blob | null | 'loading'>(car.hasVideo ? 'loading' : null);
  const [playClip, setPlayClip] = useState(car.hasVideo);
  const dialog = useRef<HTMLDivElement>(null);
  useOverlay(onClose);

  useEffect(() => {
    dialog.current?.focus();
    if (car.hasVideo) {
      getVideo(car.id).then(
        (video) => {
          setClip(video);
          if (!video) setPlayClip(false);
        },
        () => (setClip(null), setPlayClip(false)),
      );
    }
    return stopSounds;
  }, [car.id, car.hasVideo]);

  useEffect(() => {
    if (playClip || stage !== 'loading') return;
    const t = setTimeout(() => setStage('flat'), PATIENCE);
    return () => clearTimeout(t);
  }, [playClip, stage]);

  // Scene timer
  useEffect(() => {
    if (playClip || scene === END || stage === 'loading') return;
    const t = setTimeout(() => setScene((s) => s + 1), SCENES[scene]);
    return () => clearTimeout(t);
  }, [scene, run, playClip, stage]);

  // Soundtrack
  const waiting = stage === 'loading';
  useEffect(() => {
    if (playClip || waiting) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));
    if (scene === 0) {
      at(50, playRev);
      at(1750, playSlam);
      at(2100, () => speak(`${fresh ? 'New in the garage! ' : ''}${car.name}!`));
    } else if (scene === 1) {
      at(0, playRev);
      at(1100, playWhoosh);
      [0, 1, 2].forEach((i) => at(700 + i * 450, () => playBlip(i)));
    } else if (scene === 2) {
      at(0, playFanfare);
      at(500, () => speak(car.funFact));
    }
    return () => {
      timers.forEach(clearTimeout);
      if (scene !== 2) stopSounds(); // let the fun fact finish on the last screen
    };
  }, [scene, run, playClip, waiting, car.name, car.funFact, fresh]);

  // Leaving the app stops the show instead of talking in a pocket
  useEffect(() => {
    const hide = () => {
      if (!document.hidden) return;
      stopSounds();
      setScene(END);
    };
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  }, []);

  const replay = () => {
    stopSounds();
    setScene(0);
    setRun((r) => r + 1);
  };

  const skip = () => {
    if (playClip) {
      setPlayClip(false);
      setScene(END);
    } else setScene((s) => Math.min(END, s + 1));
  };

  const glow = glowColor(car.colorHex);
  const ended = scene === END;
  const flat = stage === 'flat';
  const photo = carImage(car);
  const longest = Math.max(...car.name.split(' ').map((w) => w.length), car.name.length / 2.4);
  const nameSize = `min(${Math.max(8, Math.min(19, 130 / longest)).toFixed(1)}vw, 6rem)`;

  return (
    <div ref={dialog} role="dialog" aria-modal="true" aria-label={`${car.name} showreel`} tabIndex={-1} className="fixed inset-0 z-50 overflow-hidden bg-black outline-none" style={{ '--glow': glow } as CSSProperties}>
      {playClip ? (
        clip instanceof Blob && <ClipPlayer key={run} video={clip} muted={!sound} onEnded={() => (setPlayClip(false), setScene(END))} onBroken={() => setPlayClip(false)} />
      ) : (
        <>
          {!flat && (
            <ErrorBoundary fallback={<Broken onBroken={() => setStage('flat')} />}>
              <Suspense>
                <Stage3D car={car} room={room} scene={scene} run={run} onReady={() => setStage((s) => (s === 'loading' ? '3d' : s))} onBroken={() => setStage('flat')} />
              </Suspense>
            </ErrorBoundary>
          )}
          {waiting ? (
            <p className="absolute inset-0 grid place-items-center bg-black font-display text-2xl text-muted">Lights, camera…</p>
          ) : (
            <div key={run} className="absolute inset-0">
              {scene === 0 && (
                <div className="absolute inset-0 [animation:fade-in_.4s]">
                  {/* Whole photo in sharp focus over a blurred copy, so a wide
                      picture of the car is never cropped on a tall screen */}
                  {flat && (
                    <div className="absolute inset-0 [animation:reel-reveal_4s_both]">
                      <img src={photo} alt="" className="absolute inset-0 size-full scale-110 object-cover opacity-45 blur-xl" />
                      <img src={photo} alt="" className="absolute top-[12%] h-[52%] w-full object-contain" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-[linear-gradient(transparent_55%,#000c_85%)]" />
                  <Beam side="left" />
                  <Beam side="right" />
                  <div className="absolute inset-0 bg-white [animation:reel-flash_.6s_1.75s_both] [animation-fill-mode:forwards] opacity-0" />
                  <div className="absolute inset-x-0 bottom-[16%] grid justify-items-center gap-4 px-5 text-center">
                    {fresh && <p className="font-display text-2xl text-sun [animation:reel-rise_.5s_2.5s_both]">New in the garage!</p>}
                    <h2 className="font-display leading-[.95] break-words [animation:reel-slam_.45s_1.6s_both] [text-shadow:0_4px_0_#000,0_0_40px_var(--glow)]" style={{ fontSize: nameSize }}>
                      {car.name}
                    </h2>
                    <div className="flex items-center gap-4 [animation:reel-rise_.5s_2.2s_both]">
                      {car.year && <span className="font-display text-4xl [text-shadow:0_2px_12px_#000]">{car.year}</span>}
                      <span className="text-xl">
                        <RarityBadge rarity={car.rarity} />
                      </span>
                    </div>
                  </div>
                </div>
              )}
              {scene === 1 && (
                <div className="absolute inset-0">
                  {flat && <img src={photo} alt="" className="absolute inset-y-0 left-0 h-full w-auto max-w-none min-w-full object-cover [animation:reel-kenburns_5.8s_linear_both]" />}
                  <div className="absolute inset-0 bg-[linear-gradient(transparent_35%,#000d_78%)]" />
                  <div className="absolute inset-x-0 bottom-[13%] px-6 [animation:reel-drive_.5s_cubic-bezier(.1,.9,.3,1)_both]">
                    <div className="mx-auto max-w-lg">
                      <StatBars stats={car.stats} delay={0.6} />
                    </div>
                  </div>
                </div>
              )}
              {scene >= 2 && (
                <div className="absolute inset-0">
                  <div className={flat ? 'absolute inset-0 bg-[radial-gradient(ellipse_at_50%_36%,color-mix(in_oklab,var(--glow)_60%,#000),#000_72%)]' : 'absolute inset-0 bg-[linear-gradient(transparent_48%,#000d_74%)]'} />
                  <Sparks color={glow} />
                  <div className={`absolute inset-0 grid justify-items-center gap-6 px-6 ${flat ? 'content-center pb-24' : 'content-end pb-[calc(7rem+env(safe-area-inset-bottom))]'}`}>
                    {flat && <img src={photo} alt={car.name} className="aspect-[4/3] w-full max-w-md rounded-2xl border-4 object-cover [animation:reel-rise_.6s_both]" style={{ borderColor: glow, boxShadow: `0 0 70px ${glow}` }} />}
                    <div className="grid max-w-md gap-2 text-center [animation:reel-rise_.6s_.35s_both]">
                      <p className="font-display text-3xl leading-tight">{car.name}</p>
                      <p className="text-xl leading-snug">{car.funFact || 'One of a kind, and it lives in your garage.'}</p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      <div className="absolute inset-x-0 top-0 pt-safe">
        {!playClip && (
          <div className="flex gap-1.5 px-4 pt-3" aria-hidden="true">
            {SCENES.map((ms, i) => (
              <div key={`${run}-${i}`} className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/25">
                {i <= scene && !waiting && <div className="keep-timing size-full origin-left bg-track" style={{ '--scene': `${ms}ms`, animation: i === scene ? `reel-progress ${ms}ms linear` : 'none' } as CSSProperties} />}
              </div>
            ))}
          </div>
        )}
        <div className="flex justify-between px-3 pt-2">
          <RoundButton icon={sound ? 'sound' : 'mute'} label={sound ? 'Mute' : 'Unmute'} onClick={() => onSound(!sound)} />
          <RoundButton icon="close" label="Close showreel" onClick={onClose} />
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] flex justify-center gap-3 px-5">
        {ended && !playClip ? (
          <>
            <button className="btn btn-quiet" onClick={replay}>
              <Icon name="replay" /> Replay
            </button>
            {clip instanceof Blob && (
              <button className="btn btn-quiet" onClick={() => (stopSounds(), setRun((r) => r + 1), setPlayClip(true))}>
                <Icon name="play" size={18} /> Video
              </button>
            )}
            <button className="btn track-slab" onClick={onClose}>
              <Icon name="check" /> {fresh ? 'See it parked' : 'Done'}
            </button>
          </>
        ) : (
          <button className="btn bg-black/55 px-6" onClick={skip}>
            {playClip ? 'Skip video' : 'Skip'} <Icon name="skip" size={18} />
          </button>
        )}
      </div>
    </div>
  );
}

/** Shown when the 3D set could not even load: switches to the flat show. */
function Broken({ onBroken }: { onBroken: () => void }) {
  useEffect(onBroken, []);
  return null;
}

function Beam({ side }: { side: 'left' | 'right' }) {
  const left = side === 'left';
  return (
    <div
      className="absolute -top-[10%] h-[95%] w-[46%] mix-blend-screen blur-md [animation:reel-beam_3.6s_ease-out_both]"
      style={
        {
          [side]: 0,
          '--from': left ? '38deg' : '-38deg',
          '--to': left ? '-14deg' : '14deg',
          transformOrigin: '50% 0',
          clipPath: 'polygon(44% 0, 56% 0, 100% 100%, 0 100%)',
          background: 'linear-gradient(#fff9, color-mix(in oklab, var(--glow) 35%, transparent) 45%, transparent)',
        } as CSSProperties
      }
    />
  );
}

function RoundButton({ icon, label, onClick }: { icon: 'sound' | 'mute' | 'close'; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} aria-label={label} className="grid size-13 place-items-center rounded-full bg-black/55">
      <Icon name={icon} size={26} />
    </button>
  );
}

function ClipPlayer({ video, muted, onEnded, onBroken }: { video: Blob; muted: boolean; onEnded: () => void; onBroken: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    // Some phones refuse to start a video with sound by themselves
    ref.current?.play().catch((err: Error) => err.name === 'NotAllowedError' && setBlocked(true));
  }, []);
  return (
    <>
      <video ref={ref} src={blobUrl(video)} muted={muted} playsInline onPlay={() => setBlocked(false)} onEnded={onEnded} onError={onBroken} className="absolute inset-0 size-full object-contain" />
      {blocked && (
        <button className="track-slab absolute top-1/2 left-1/2 grid size-24 -translate-1/2 place-items-center rounded-full" aria-label="Play video" onClick={() => void ref.current?.play()}>
          <Icon name="play" size={44} />
        </button>
      )}
    </>
  );
}

/** Neon sparks rising around the car, drawn on one small canvas. */
function Sparks({ color }: { color: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d')!;
    const w = (canvas.width = canvas.clientWidth);
    const h = (canvas.height = canvas.clientHeight);
    const colors = [color, '#ff6a13', '#ffcf33', '#ffffff'];
    const spawn = (burst: boolean) => {
      const angle = Math.random() * Math.PI * 2;
      const force = burst ? 120 + Math.random() * 420 : 0;
      return {
        x: burst ? w / 2 : Math.random() * w,
        y: burst ? h * 0.4 : h + 10,
        vx: Math.cos(angle) * force + (Math.random() - 0.5) * 30,
        vy: Math.sin(angle) * force - (burst ? 80 : 60 + Math.random() * 130),
        life: burst ? 1 + Math.random() * 1.4 : 3 + Math.random() * 3,
        size: 1.5 + Math.random() * 2.5,
        color: colors[Math.floor(Math.random() * colors.length)],
      };
    };
    const sparks = Array.from({ length: 90 }, () => spawn(true));
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';
      sparks.forEach((s, i) => {
        s.life -= dt;
        if (s.life <= 0) sparks[i] = s = i < 55 ? spawn(false) : s;
        if (s.life <= 0) return;
        s.vx *= 1 - dt * 1.2;
        s.vy *= 1 - dt * 0.3;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        ctx.globalAlpha = Math.min(1, s.life);
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.size;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x - s.vx * 0.04, s.y - s.vy * 0.04 + 1);
        ctx.stroke();
      });
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [color]);
  return <canvas ref={ref} className="absolute inset-0 size-full" aria-hidden="true" />;
}
