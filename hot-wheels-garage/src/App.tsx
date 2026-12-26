import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CarSheet } from './components/CarSheet';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Collection } from './components/Collection';
import { Icon } from './components/Icon';
import { ScanFlow } from './components/ScanFlow';
import { Settings } from './components/Settings';
import { Showreel } from './components/Showreel';
import { Showroom } from './components/Showroom';
import { configureAudio, unlockAudio } from './lib/audio';
import { checkBuilder, connectBuilder, resumeBuilds, saveCarPatch, startBuild } from './lib/builder';
import { DEFAULT_PREFS, editCar, keepStorage, loadCars, loadPrefs, putCar, removeCars, savePrefs, seedOnce } from './lib/db';
import { makeStarterCars } from './lib/starters';
import { lookOf, type Car, type Prefs } from './lib/types';

const Race = lazy(() => import('./components/Race'));

type Tab = 'showroom' | 'collection';
type Screen = { kind: 'scan' } | { kind: 'edit'; id: string } | { kind: 'reel'; id: string; fresh: boolean } | { kind: 'race'; id: string } | null;

export default function App() {
  const [cars, setCars] = useState<Car[] | null>(null);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [tab, setTab] = useState<Tab>('showroom');
  const [openId, setOpenId] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>(null);
  const [settings, setSettings] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [storageError, setStorageError] = useState(false);

  const reload = useCallback(async () => setCars(await loadCars()), []);

  // The 3D builder saves by itself; this keeps what is on screen in step.
  useEffect(() => connectBuilder((id, patch) => setCars((all) => all?.map((c) => (c.id === id ? { ...c, ...patch } : c)) ?? null)), []);

  useEffect(() => {
    void (async () => {
      try {
        const saved = await loadPrefs();
        setPrefs(saved);
        configureAudio(saved);
        await seedOnce(makeStarterCars);
        const all = await loadCars();
        setCars(all);
        resumeBuilds(all);
        void checkBuilder();
      } catch (err) {
        console.error(err);
        setStorageError(true);
        setCars([]);
      }
    })();
  }, [reload]);

  // Phones only allow sound after a touch, so wake the audio on each one.
  useEffect(() => {
    window.addEventListener('pointerup', unlockAudio);
    return () => window.removeEventListener('pointerup', unlockAudio);
  }, []);

  const changePrefs = useCallback((next: Prefs) => {
    setPrefs(next);
    configureAudio(next);
    void savePrefs(next).catch(console.error);
  }, []);

  const saveCar = async (car: Car, isNew: boolean) => {
    await (isNew ? putCar({ ...car, ...(await firstPicture(car)) }) : editCar(car));
    void keepStorage();
    await reload();
  };

  const deleteCars = async (ids: string[]) => {
    await removeCars(ids);
    setOpenId(null);
    await reload();
  };

  const find = useCallback((id: string | null) => cars?.find((c) => c.id === id) ?? null, [cars]);
  const openCar = find(openId);
  const editing = screen?.kind === 'edit' ? find(screen.id) : null;
  const starring = screen?.kind === 'reel' ? find(screen.id) : null;
  const starters = useMemo(() => cars?.filter((c) => c.isStarter) ?? [], [cars]);
  const racing = screen?.kind === 'race' ? find(screen.id) : null;
  const covered = screen !== null || settings;

  // Take a studio picture of each car that looks different in 3D now, one at a time
  const noPictures = useRef(false);
  useEffect(() => {
    const car = cars?.find((c) => !c.picture || c.pictureOf !== lookOf(c));
    if (!car || covered || noPictures.current) return;
    let stale = false;
    const t = setTimeout(async () => {
      try {
        const { renderPicture } = await import('./three/picture');
        const picture = stale ? null : await renderPicture(car);
        if (picture && !stale) await saveCarPatch(car.id, { picture, pictureOf: lookOf(car) });
      } catch (err) {
        console.warn('No studio pictures on this phone', err);
        noPictures.current = true;
      }
    }, 500);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [cars, covered]);

  if (!cars) return <div className="grid h-full place-items-center font-display text-2xl text-muted">Opening the garage…</div>;

  return (
    <div className="flex h-full flex-col">
      <main className="relative min-h-0 flex-1">
        <div className={tab === 'showroom' ? 'absolute inset-0' : 'hidden'}>
          <Showroom cars={cars} paused={tab !== 'showroom' || covered} focusId={focusId} room={prefs.room} onRoom={(room) => changePrefs({ ...prefs, room })} onRace={(id) => setScreen({ kind: 'race', id })} onOpen={setOpenId} onSettings={() => setSettings(true)} onScan={() => setScreen({ kind: 'scan' })} />
        </div>
        {tab === 'collection' && (
          <Collection
            cars={cars}
            starters={starters}
            onOpen={setOpenId}
            onSettings={() => setSettings(true)}
            onScan={() => setScreen({ kind: 'scan' })}
            onRemoveStarters={() => void deleteCars(starters.map((c) => c.id))}
          />
        )}
        {storageError && (
          <p role="alert" className="absolute inset-x-4 top-[calc(5rem+env(safe-area-inset-top))] z-20 rounded-xl bg-danger p-3 font-bold text-asphalt">
            This browser is blocking storage, so cars can't be saved. Turn off private browsing and open the app again.
          </p>
        )}
      </main>

      <nav className="z-10 grid shrink-0 grid-cols-[1fr_auto_1fr] items-center border-t border-line bg-panel pb-safe" aria-label="Main">
        <TabButton icon="showroom" label="Showroom" on={tab === 'showroom'} onClick={() => setTab('showroom')} />
        <button className="btn track-slab mx-1 my-2 min-h-14 rounded-2xl px-5 font-display text-xl font-normal" onClick={() => setScreen({ kind: 'scan' })}>
          <Icon name="camera" size={26} />
          Scan Car
        </button>
        <TabButton icon="grid" label="Collection" on={tab === 'collection'} onClick={() => setTab('collection')} />
      </nav>

      {openCar && !screen && (
        <CarSheet
          car={openCar}
          onClose={() => setOpenId(null)}
          onReel={() => setScreen({ kind: 'reel', id: openCar.id, fresh: false })}
          onRace={() => setScreen({ kind: 'race', id: openCar.id })}
          onEdit={() => setScreen({ kind: 'edit', id: openCar.id })}
          onDelete={() => void deleteCars([openCar.id])}
          onChanged={() => void reload()}
          onShowroom={
            tab === 'collection'
              ? () => {
                  setFocusId(openCar.id);
                  setOpenId(null);
                  setTab('showroom');
                }
              : undefined
          }
        />
      )}
      {settings && <Settings prefs={prefs} cars={cars} starters={starters} onPrefs={changePrefs} onRemoveStarters={() => void deleteCars(starters.map((c) => c.id))} onImported={reload} onClose={() => setSettings(false)} />}
      {(screen?.kind === 'scan' || editing) && (
        <ScanFlow
          key={editing?.id ?? 'new'}
          editing={editing}
          onClose={() => setScreen(null)}
          onSave={async (car) => {
            await saveCar(car, !editing);
            if (editing) return setScreen(null);
            void startBuild(car).catch(console.error);
            setFocusId(car.id);
            setOpenId(null);
            setTab('showroom');
            setScreen({ kind: 'reel', id: car.id, fresh: true });
          }}
        />
      )}
      {starring && screen?.kind === 'reel' && (
        <Showreel car={starring} room={prefs.room} fresh={screen.fresh} sound={prefs.sound} onSound={(sound) => changePrefs({ ...prefs, sound })} onClose={() => setScreen(null)} />
      )}
      {racing && (
        <ErrorBoundary fallback={<NoRace onClose={() => setScreen(null)} />}>
          <Suspense fallback={<div className="fixed inset-0 z-50 grid place-items-center bg-asphalt font-display text-2xl text-muted">Building the track…</div>}>
            <Race car={racing} cars={cars} room={prefs.room} onClose={() => setScreen(null)} />
          </Suspense>
        </ErrorBoundary>
      )}
    </div>
  );
}

/** So the raw photo never shows up, not even for a moment. */
async function firstPicture(car: Car): Promise<Pick<Car, 'picture' | 'pictureOf'>> {
  try {
    const { renderPicture } = await import('./three/picture');
    const picture = await Promise.race([renderPicture(car), new Promise<null>((done) => setTimeout(done, 4000, null))]);
    return { picture, pictureOf: lookOf(car) };
  } catch {
    return { picture: null };
  }
}

function NoRace({ onClose }: { onClose: () => void }) {
  return (
    <div role="alertdialog" aria-label="Race" className="fixed inset-0 z-50 grid content-center justify-items-center gap-4 bg-asphalt px-6 text-center">
      <p className="font-display text-3xl">The race track could not open</p>
      <p className="text-muted">This phone could not start 3D graphics. Close other apps and try again.</p>
      <button className="btn track-slab" onClick={onClose}>
        Back to the garage
      </button>
    </div>
  );
}

function TabButton({ icon, label, on, onClick }: { icon: 'showroom' | 'grid'; label: string; on: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} aria-current={on ? 'page' : undefined} className={`grid h-full min-h-16 place-items-center content-center gap-0.5 text-[0.95rem] font-bold ${on ? 'text-ink' : 'text-muted'}`}>
      <Icon name={icon} />
      {label}
      <span className={`h-1 w-8 rounded-full ${on ? 'bg-track' : ''}`} />
    </button>
  );
}
