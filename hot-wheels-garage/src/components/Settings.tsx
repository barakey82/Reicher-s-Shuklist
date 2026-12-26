import { useEffect, useState } from 'react';
import { createBackup, importBackup } from '../lib/backup';
import type { Car, Prefs } from '../lib/types';
import { ConfirmButton, Sheet, Toggle } from './ui';

interface Props {
  prefs: Prefs;
  cars: Car[];
  starters: Car[];
  onPrefs: (prefs: Prefs) => void;
  onRemoveStarters: () => void;
  onImported: () => Promise<void>;
  onClose: () => void;
}

const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0);
const plural = (n: number) => `${n} ${n === 1 ? 'car' : 'cars'}`;

export function Settings({ prefs, cars, starters, onPrefs, onRemoveStarters, onImported, onClose }: Props) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [backup, setBackup] = useState<File | null>(null);
  const [withVideos, setWithVideos] = useState(false);
  const [used, setUsed] = useState<number | null>(null);
  const hasVideos = cars.some((c) => c.hasVideo);

  useEffect(() => {
    void navigator.storage?.estimate?.().then((e) => setUsed(e.usage ?? null), () => null);
  }, [cars]);
  useEffect(() => setBackup(null), [cars, withVideos]);

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setNote('');
    try {
      await job();
    } catch (err) {
      console.error(err);
      setNote(err instanceof Error && err.message.endsWith('.') ? err.message : 'That did not work. The phone may be out of space.');
    } finally {
      setBusy(false);
    }
  };

  // Building and saving are two taps: phones only open the share menu
  // straight after a tap, and packing a big collection takes a moment.
  const save = async () => {
    if (!backup) return;
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [backup] })) {
      try {
        await navigator.share({ files: [backup] });
        return;
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
      }
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(backup);
    link.download = backup.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    setNote('Backup saved to your downloads.');
  };

  return (
    <Sheet title="Settings" onClose={onClose}>
      <Toggle label="Sound" hint="Engines, whooshes and voice" on={prefs.sound} onChange={(sound) => onPrefs({ ...prefs, sound })} />
      <Toggle label="Announcer voice" hint="Reads out names and fun facts" on={prefs.voice} onChange={(voice) => onPrefs({ ...prefs, voice })} />

      <h3 className="mt-5 font-display text-xl">Backup</h3>
      <p className="mt-1 text-muted">Cars live only on this phone. Save a backup now and then, or use one to move to a new phone.</p>
      {hasVideos && <Toggle label="Include videos" hint="Makes the file much bigger" on={withVideos} onChange={setWithVideos} />}
      <div className="mt-3 grid gap-2">
        {backup ? (
          <button className="btn track-slab" onClick={() => void save()}>
            Save backup file ({megabytes(backup.size)} MB)
          </button>
        ) : (
          <button className="btn track-slab" disabled={busy || !cars.length} onClick={() => void run(async () => setBackup(await createBackup(withVideos)))}>
            {busy ? 'Working…' : 'Export Backup'}
          </button>
        )}
        <label className={`btn btn-quiet cursor-pointer focus-within:outline-3 focus-within:outline-sun ${busy ? 'opacity-50' : ''}`}>
          Import Backup
          <input
            type="file"
            accept=".json,application/json"
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              void run(async () => {
                const r = await importBackup(file);
                await onImported();
                setNote([`${plural(r.added)} added`, r.updated && `${plural(r.updated)} updated`, r.skipped && `${plural(r.skipped)} could not be read`].filter(Boolean).join(', ') + '.');
              });
            }}
          />
        </label>
      </div>
      <p role="status" className="min-h-7 pt-2 text-sun">{note}</p>

      {starters.length > 0 && (
        <>
          <h3 className="mt-2 font-display text-xl">Starter cars</h3>
          <ConfirmButton className="mt-2 w-full" label={`Remove ${plural(starters.length)} that came with the app`} confirmLabel="Yes, remove them" onConfirm={onRemoveStarters} />
        </>
      )}
      {used !== null && <p className="mt-5 text-[0.95rem] text-muted">Storage used: {megabytes(used)} MB</p>}
    </Sheet>
  );
}
