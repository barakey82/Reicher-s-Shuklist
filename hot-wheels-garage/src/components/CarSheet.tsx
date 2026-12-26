import { useState } from 'react';
import { canBuild, saveCarPatch, startBuild, useBuilderOn, useProgress } from '../lib/builder';
import { setVideo } from '../lib/db';
import { carImage } from '../lib/images';
import type { Car } from '../lib/types';
import { Icon } from './Icon';
import { ConfirmButton, RarityBadge, Sheet, StatBars } from './ui';

const MAX_VIDEO_MB = 150;

interface Props {
  car: Car;
  onClose: () => void;
  onReel: () => void;
  onRace: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onChanged: () => void;
  onShowroom?: () => void;
}

export function CarSheet({ car, onClose, onReel, onRace, onEdit, onDelete, onChanged, onShowroom }: Props) {
  return (
    <Sheet title={car.name} onClose={onClose}>
      <img src={carImage(car)} alt={car.name} className="aspect-[4/3] w-full rounded-2xl object-cover" />
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <RarityBadge rarity={car.rarity} />
        {car.year && <span className="font-bold">{car.year}</span>}
        {car.series && <span className="text-muted">{car.series}</span>}
      </div>
      <button className="btn track-slab mt-4 min-h-16 w-full font-display text-2xl font-normal" onClick={onReel}>
        <Icon name="play" size={26} /> Watch Showreel
      </button>
      <button className="btn btn-quiet mt-2 min-h-14 w-full font-display text-xl font-normal" onClick={onRace}>
        <Icon name="flag" /> Race the loop
      </button>
      <RealModel car={car} />
      <div className="mt-5">
        <StatBars stats={car.stats} />
      </div>
      {car.funFact && <p className="mt-5 border-l-4 border-sun pl-3 text-lg leading-snug">{car.funFact}</p>}

      <div className="mt-6 grid grid-cols-2 gap-2">
        {onShowroom && (
          <button className="btn btn-quiet col-span-2" onClick={onShowroom}>
            <Icon name="showroom" /> See it in the showroom
          </button>
        )}
        <button className="btn btn-quiet" onClick={onEdit}>
          <Icon name="pencil" size={20} /> Edit
        </button>
        <ConfirmButton label={<><Icon name="trash" size={20} /> Delete</>} confirmLabel="Delete forever?" onConfirm={onDelete} />
      </div>
      <ProVideo car={car} onChanged={onChanged} />
    </Sheet>
  );
}

/** Where the real 3D model of this car stands. */
function RealModel({ car }: { car: Car }) {
  const on = useBuilderOn();
  const progress = useProgress(car.id);
  const { model } = car;
  if (model?.status === 'building') {
    return (
      <div role="status" className="mt-4 rounded-2xl bg-raised p-4">
        <p className="font-bold">Building the real 3D model… {progress}%</p>
        <div className="mt-2 h-3 overflow-hidden rounded-md bg-asphalt/80">
          <div className="track-slab h-full transition-[width] duration-1000" style={{ width: `${Math.max(4, progress)}%` }} />
        </div>
        <p className="mt-2 text-muted">This takes a few minutes. You can keep playing.</p>
      </div>
    );
  }
  if (model?.status === 'ready') {
    return (
      <div className="mt-2 grid grid-cols-2 gap-2">
        {model.message && <p className="col-span-2 rounded-xl bg-raised p-3">{model.message}</p>}
        <button className="btn btn-quiet" onClick={() => void saveCarPatch(car.id, { model: { ...model, flip: !model.flip }, picture: null }).catch(console.error)}>
          <Icon name="turn" size={20} /> Turn it round
        </button>
        {on && canBuild(car) && <ConfirmButton label={<><Icon name="cube" size={20} /> Build again</>} confirmLabel="Uses credit. Sure?" onConfirm={() => void startBuild(car).catch(console.error)} />}
      </div>
    );
  }
  if (!canBuild(car) || (!on && !model)) return null;
  return (
    <div className="mt-2">
      {model?.message && <p className="mb-2 rounded-xl bg-raised p-3">{model.message}</p>}
      <button className="btn btn-quiet w-full" onClick={() => void startBuild(car).catch(console.error)}>
        <Icon name="cube" /> {model ? 'Try the 3D model again' : 'Build the real 3D model'}
      </button>
    </div>
  );
}

function ProVideo({ car, onChanged }: { car: Car; onChanged: () => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const prompt = car.aiVideoPrompt || `Cinematic low-angle video of a ${car.name} die-cast car, body colour ${car.colorHex}, racing down a glowing orange track at night, neon reflections, slow motion.`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      setNote('Prompt copied. Paste it into any AI video app.');
    } catch {
      setNote('Copying is blocked here. Press and hold the prompt to copy it.');
    }
  };

  const change = async (file: File | null) => {
    if (file && !file.type.startsWith('video/')) return setNote('That is not a video file.');
    if (file && file.size > MAX_VIDEO_MB * 1024 * 1024) return setNote(`That video is too big. The limit is ${MAX_VIDEO_MB} MB.`);
    setBusy(true);
    try {
      await setVideo(car.id, file);
      setNote(file ? 'Video attached. The showreel will play it now.' : 'Video removed.');
      onChanged();
    } catch (err) {
      console.error(err);
      setNote('The video could not be saved. The phone may be out of space.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="mt-5 border-t border-line pt-3">
      <summary className="cursor-pointer py-2 text-muted">For grown-ups: real AI video</summary>
      <p className="mt-1 rounded-lg bg-asphalt p-3 text-[0.95rem] select-text">{prompt}</p>
      <div className="mt-3 grid gap-2">
        <button className="btn btn-quiet" onClick={() => void copy()}>
          Copy AI Video Prompt
        </button>
        <label className={`btn btn-quiet cursor-pointer focus-within:outline-3 focus-within:outline-sun ${busy ? 'opacity-50' : ''}`}>
          {busy ? 'Saving…' : car.hasVideo ? 'Replace Custom MP4 Video' : 'Attach Custom MP4 Video'}
          <input
            type="file"
            accept="video/mp4,video/*"
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void change(file);
            }}
          />
        </label>
        {car.hasVideo && (
          <button className="btn btn-quiet text-danger" disabled={busy} onClick={() => void change(null)}>
            Remove video
          </button>
        )}
      </div>
      <p role="status" className="min-h-6 pt-2 text-[0.95rem] text-sun">{note}</p>
    </details>
  );
}
