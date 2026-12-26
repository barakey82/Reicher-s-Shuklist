import { useEffect, useRef, useState } from 'react';
import { DEFAULT_COLOR, normalizeCarDetails } from '../../shared/car-schema.mjs';
import { identifyCar, ScanError } from '../lib/api';
import { unlockAudio } from '../lib/audio';
import { blobUrl, compressPhoto, guessColor } from '../lib/images';
import { useOverlay } from '../lib/overlays';
import { placeholderArt } from '../lib/starters';
import { BODY_LABELS, BODY_TYPES, RARITIES, type Car, type CarDetails } from '../lib/types';
import { Icon } from './Icon';
import { STATS } from './ui';

interface Props {
  editing: Car | null;
  onClose: () => void;
  onSave: (car: Car) => Promise<void>;
}

type Step = 'photos' | 'scanning' | 'review';

const newId = () => crypto.randomUUID?.() ?? `car-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const BLANK: CarDetails = { name: '', year: '', series: '', rarity: 'Mainline', colorHex: DEFAULT_COLOR, accentHex: '#f2f5fb', bodyType: 'street', funFact: '', stats: { speed: 70, style: 70, stunt: 70 }, aiVideoPrompt: '' };

export function ScanFlow({ editing, onClose, onSave }: Props) {
  const [step, setStep] = useState<Step>(editing ? 'review' : 'photos');
  const [carPhoto, setCarPhoto] = useState<Blob | null>(editing?.photo ?? null);
  const [basePhoto, setBasePhoto] = useState<Blob | null>(editing?.basePhoto ?? null);
  const [details, setDetails] = useState<CarDetails>(editing ?? BLANK);
  const [fromAi, setFromAi] = useState(false);
  const [error, setError] = useState('');
  const [canRetry, setCanRetry] = useState(true);
  const [saving, setSaving] = useState(false);
  const request = useRef<AbortController | null>(null);

  const cancelScan = () => {
    request.current?.abort();
    setStep('photos');
  };
  const back = () => {
    if (saving) return;
    if (step === 'scanning') cancelScan();
    else if (step === 'review' && !editing) setStep('photos');
    else onClose();
  };
  useOverlay(back);
  useEffect(() => () => request.current?.abort(), []);

  const scan = async () => {
    const controller = new AbortController();
    request.current = controller;
    setError('');
    setStep('scanning');
    try {
      const found = await identifyCar(carPhoto, basePhoto, controller.signal);
      if (controller.signal.aborted) return;
      setDetails(found);
      setFromAi(true);
      setStep('review');
    } catch (err) {
      if (controller.signal.aborted) return;
      console.error(err);
      setCanRetry(!(err instanceof ScanError) || err.canRetry);
      setError(err instanceof ScanError ? err.message : 'Something went wrong with that scan.');
      setStep('photos');
    }
  };

  const typeItIn = async () => {
    const photo = carPhoto ?? basePhoto;
    setDetails(fromAi || details.name ? details : { ...BLANK, colorHex: photo ? await guessColor(photo) : DEFAULT_COLOR });
    setError('');
    setStep('review');
  };

  const save = async () => {
    unlockAudio(); // the showreel starts by itself right after this tap
    setSaving(true);
    setError('');
    try {
      const clean = normalizeCarDetails(details) as CarDetails;
      const now = Date.now();
      await onSave({
        ...clean,
        id: editing?.id ?? newId(),
        photo: carPhoto ?? basePhoto ?? (await placeholderArt(clean.colorHex)),
        basePhoto,
        photoKind: editing && carPhoto === editing.photo ? editing.photoKind : carPhoto ? 'car' : basePhoto ? 'base' : 'drawn',
        picture: null,
        model: null,
        hasVideo: editing?.hasVideo ?? false,
        isStarter: editing?.isStarter ?? false,
        createdAt: editing?.createdAt ?? now,
        updatedAt: now,
      });
    } catch (err) {
      console.error(err);
      setError('Could not save the car. The phone may be out of space.');
      setSaving(false);
    }
  };

  const title = editing ? 'Edit car' : step === 'review' ? (fromAi ? 'Is this your car?' : 'Car details') : 'Scan a car';

  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-40 flex flex-col bg-asphalt pt-safe [animation:fade-in_.2s]">
      <header className="px-safe flex shrink-0 items-center gap-2 py-2">
        <h2 className="flex-1 font-display text-3xl">{title}</h2>
        {step !== 'scanning' && (
          <button className="grid size-12 place-items-center rounded-full" onClick={onClose} aria-label="Close" disabled={saving}>
            <Icon name="close" />
          </button>
        )}
      </header>

      {step === 'photos' && (
        <>
          <div className="px-safe min-h-0 flex-1 overflow-y-auto pb-4">
            {error && (
              <div role="alert" className="mb-4 rounded-2xl bg-sun p-4 text-asphalt">
                <p className="font-bold">{error}</p>
                <p>{canRetry ? 'Try the scan again, or type the details in yourself.' : 'You can still park this car: type the details in yourself.'}</p>
              </div>
            )}
            <div className="mx-auto grid max-w-lg gap-4">
              <PhotoSlot title="Car photo" hint="Best from the side: the whole car, close up, in good light. It gets built in 3D from this photo." photo={carPhoto} onPhoto={setCarPhoto} main />
              <PhotoSlot title="Underside photo" hint="Optional. The tiny writing on the base helps find the exact name." photo={basePhoto} onPhoto={setBasePhoto} />
            </div>
          </div>
          <footer className="px-safe shrink-0 border-t border-line bg-panel pt-3 pb-[calc(.75rem+env(safe-area-inset-bottom))]">
            <div className="mx-auto grid max-w-lg gap-2">
              <button className={`btn ${error && !canRetry ? 'order-last' : 'track-slab min-h-16 font-display text-2xl font-normal'}`} disabled={!carPhoto && !basePhoto} onClick={() => void scan()}>
                {error ? 'Scan again' : 'Identify my car'}
              </button>
              <button className={`btn ${error && !canRetry ? 'track-slab min-h-16 font-display text-2xl font-normal' : ''}`} onClick={() => void typeItIn()}>
                Type it in myself
              </button>
            </div>
          </footer>
        </>
      )}

      {step === 'scanning' && <Scanning photo={(carPhoto ?? basePhoto)!} onCancel={cancelScan} />}

      {step === 'review' && (
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            if (!saving) void save();
          }}
        >
          <div className="px-safe min-h-0 flex-1 overflow-y-auto pb-6">
            <div className="mx-auto max-w-lg">
              <ReviewFields details={details} onChange={setDetails} photo={carPhoto ?? basePhoto} fromAi={fromAi} />
              {editing && (
                <div className="mt-6 grid gap-4">
                  <PhotoSlot title="Car photo" hint="Used to build the 3D model." photo={carPhoto} onPhoto={(p) => p && setCarPhoto(p)} required main />
                  <PhotoSlot title="Underside photo" hint="Optional." photo={basePhoto} onPhoto={setBasePhoto} />
                </div>
              )}
            </div>
          </div>
          <footer className="px-safe shrink-0 border-t border-line bg-panel pt-3 pb-[calc(.75rem+env(safe-area-inset-bottom))]">
            {error && <p role="alert" className="pb-2 text-center font-bold text-danger">{error}</p>}
            <div className="mx-auto flex max-w-lg gap-2">
              {!editing && (
                <button type="button" className="btn btn-quiet" onClick={() => setStep('photos')} disabled={saving}>
                  Back
                </button>
              )}
              <button type="submit" className="btn track-slab min-h-16 flex-1 font-display text-2xl font-normal" disabled={saving || !details.name.trim()}>
                {saving ? 'Parking…' : editing ? 'Save changes' : 'Park it in my garage'}
              </button>
            </div>
          </footer>
        </form>
      )}
    </div>
  );
}

function PhotoSlot({ title, hint, photo, onPhoto, main, required }: { title: string; hint: string; photo: Blob | null; onPhoto: (photo: Blob | null) => void; main?: boolean; required?: boolean }) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');

  // A plain file input opens the phone's own camera app, which can focus
  // up close. Browser viewfinders cannot read the tiny text on a base.
  const input = (capture: boolean) => (
    <input
      type="file"
      accept="image/*"
      {...(capture ? { capture: 'environment' as const } : {})}
      className="sr-only"
      aria-label={`${title}: ${capture ? 'take photo' : 'choose from gallery'}`}
      onChange={async (e) => {
        const file = e.target.files?.[0];
        e.target.value = ''; // so the same photo can be picked again
        if (!file) return;
        setState('busy');
        try {
          onPhoto(await compressPhoto(file));
          setState('idle');
        } catch {
          setState('failed');
        }
      }}
    />
  );
  const focus = 'cursor-pointer focus-within:outline-3 focus-within:outline-sun';

  return (
    <section className="rounded-2xl bg-panel p-4">
      <div className="flex items-start gap-3">
        <div className="flex-1">
          <h3 className="font-display text-xl">{title}</h3>
          <p className="leading-snug text-muted">{hint}</p>
        </div>
        {photo && !required && (
          <button type="button" className="grid size-11 place-items-center rounded-full" aria-label={`Remove ${title.toLowerCase()}`} onClick={() => onPhoto(null)}>
            <Icon name="trash" size={20} />
          </button>
        )}
      </div>
      {photo && <img src={blobUrl(photo)} alt={title} className={`mt-3 w-full rounded-xl object-cover ${main ? 'aspect-[4/3]' : 'aspect-[2/1]'}`} />}
      {state === 'failed' && <p role="alert" className="mt-3 font-bold text-danger">That picture would not open. Try another one.</p>}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <label className={`btn ${main && !photo ? 'track-slab' : 'btn-quiet'} ${focus}`}>
          <Icon name="camera" /> {state === 'busy' ? 'Loading…' : photo ? 'Retake' : 'Take Photo'}
          {input(true)}
        </label>
        <label className={`btn btn-quiet ${focus}`}>
          <Icon name="gallery" /> Gallery
          {input(false)}
        </label>
      </div>
    </section>
  );
}

const SCAN_LINES = ['Checking the wheels…', 'Reading the tiny letters…', 'Looking through the car books…', 'Measuring the coolness…', 'Almost there…'];

function Scanning({ photo, onCancel }: { photo: Blob; onCancel: () => void }) {
  const [line, setLine] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setLine((l) => Math.min(l + 1, SCAN_LINES.length - 1)), 2600);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="px-safe grid flex-1 content-center justify-items-center gap-6 pb-safe">
      <div className="relative w-full max-w-sm overflow-hidden rounded-2xl">
        <img src={blobUrl(photo)} alt="Your car" className="aspect-square w-full object-cover opacity-80" />
        <div className="absolute inset-x-0 h-1.5 bg-track shadow-[0_0_30px_10px_#ff6a13aa] [animation:scan-line_2.4s_ease-in-out_infinite]" />
      </div>
      <p role="status" className="font-display text-2xl">{SCAN_LINES[line]}</p>
      <button className="btn btn-quiet" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}

function ReviewFields({ details, onChange, photo, fromAi }: { details: CarDetails; onChange: (d: CarDetails) => void; photo: Blob | null; fromAi: boolean }) {
  const set = (patch: Partial<CarDetails>) => onChange({ ...details, ...patch });
  return (
    <div className="grid gap-4">
      {photo && <img src={blobUrl(photo)} alt="Your car" className="aspect-[2/1] w-full rounded-2xl object-cover" />}
      {fromAi && <p className="text-muted">Check the name against the bottom of the car. Fix anything that looks wrong.</p>}
      <Field label="Name">
        <input className="field font-bold" value={details.name} onChange={(e) => set({ name: e.target.value })} maxLength={80} required autoComplete="off" placeholder="Twin Mill" />
      </Field>
      <div className="grid grid-cols-[6.5rem_1fr] gap-3">
        <Field label="Year">
          <input className="field" value={details.year} onChange={(e) => set({ year: e.target.value })} maxLength={12} inputMode="numeric" autoComplete="off" placeholder="2023" />
        </Field>
        <Field label="Series">
          <input className="field" value={details.series} onChange={(e) => set({ series: e.target.value })} maxLength={60} autoComplete="off" placeholder="HW J-Imports" />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Rarity">
          <select className="field" value={details.rarity} onChange={(e) => set({ rarity: e.target.value as CarDetails['rarity'] })}>
            {RARITIES.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </Field>
        <Field label="Shape">
          <select className="field" value={details.bodyType} onChange={(e) => set({ bodyType: e.target.value as CarDetails['bodyType'] })}>
            {BODY_TYPES.map((t) => (
              <option key={t} value={t}>
                {BODY_LABELS[t]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Main color">
          <input type="color" className="field p-1.5" value={details.colorHex} onChange={(e) => set({ colorHex: e.target.value })} />
        </Field>
        <Field label="Stripe color">
          <input type="color" className="field p-1.5" value={details.accentHex} onChange={(e) => set({ accentHex: e.target.value })} />
        </Field>
      </div>
      <div>
        {STATS.map(([key, label]) => (
          <label key={key} className="grid grid-cols-[3.6rem_1fr_2.4rem] items-center gap-3">
            <span className="font-bold">{label}</span>
            <input type="range" min={1} max={100} value={details.stats[key]} onChange={(e) => set({ stats: { ...details.stats, [key]: Number(e.target.value) } })} className="slider" style={{ '--fill': `${details.stats[key]}%` } as React.CSSProperties} />
            <span className="text-right font-display text-2xl">{details.stats[key]}</span>
          </label>
        ))}
      </div>
      <Field label="Fun fact">
        <textarea className="field" rows={3} value={details.funFact} onChange={(e) => set({ funFact: e.target.value })} maxLength={320} placeholder="What makes this car awesome?" />
      </Field>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block font-bold">{label}</span>
      {children}
    </label>
  );
}
