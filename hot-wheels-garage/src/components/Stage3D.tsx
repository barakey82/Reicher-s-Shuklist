import { useEffect, useRef } from 'react';
import type { Car, RoomStyle } from '../lib/types';
import { LoopEngine } from '../three/LoopEngine';

interface Props {
  car: Car;
  room: RoomStyle;
  scene: number;
  /** Changes when the show starts over. */
  run: number;
  onReady: () => void;
  onBroken: () => void;
}

/** The 3D set of the showreel: the car on its stand, then through the loop. */
export default function Stage3D({ car, room, scene, run, onReady, onBroken }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<LoopEngine | null>(null);
  const latest = useRef({ car, room, scene, onReady, onBroken });
  latest.current = { car, room, scene, onReady, onBroken };

  useEffect(() => {
    const canvas = document.createElement('canvas');
    canvas.className = 'block h-full w-full';
    host.current!.append(canvas);
    let gone = false;
    try {
      const { car, room, scene } = latest.current;
      const stage = new LoopEngine(canvas, 'reel', room, car, null, { onHud() {}, onNews() {}, onFatal: () => latest.current.onBroken() });
      engine.current = stage;
      stage.ready.then(
        () => {
          if (gone) return;
          stage.setScene(scene);
          latest.current.onReady();
        },
        () => gone || latest.current.onBroken(),
      );
    } catch (err) {
      console.warn('No 3D showreel on this phone', err);
      latest.current.onBroken();
    }
    return () => {
      gone = true;
      engine.current?.dispose();
      engine.current = null;
      canvas.remove();
    };
  }, []);

  useEffect(() => engine.current?.setScene(scene), [scene, run]);
  return <div ref={host} className="absolute inset-0" aria-hidden="true" />;
}
