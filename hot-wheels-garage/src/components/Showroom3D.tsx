import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Car, RoomStyle } from '../lib/types';
import { ShowroomEngine, type ViewMode } from '../three/ShowroomEngine';

interface Props {
  cars: Car[];
  room: RoomStyle;
  paused: boolean;
  engineRef: RefObject<ShowroomEngine | null>;
  onReady: () => void;
  onActive: (id: string | null) => void;
  onMode: (mode: ViewMode) => void;
  onOpen: (id: string) => void;
}

export default function Showroom3D({ cars, room, paused, engineRef, ...events }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef(events);
  latest.current = events;
  const firstRoom = useRef(room);
  const [, setFatal] = useState();

  useEffect(() => {
    // A canvas can only ever own one WebGL context, so each engine gets its own.
    const canvas = document.createElement('canvas');
    canvas.className = 'block h-full w-full touch-none';
    host.current!.append(canvas);
    // Throws without WebGL; the error boundary then shows the 2D showroom.
    const engine = new ShowroomEngine(canvas, firstRoom.current, {
      onActive: (id) => latest.current.onActive(id),
      onMode: (mode) => latest.current.onMode(mode),
      onOpen: (id) => latest.current.onOpen(id),
      onFatal: (err) =>
        setFatal(() => {
          throw err;
        }),
    });
    engineRef.current = engine;
    latest.current.onReady();
    return () => {
      engine.dispose();
      canvas.remove();
      engineRef.current = null;
    };
  }, [engineRef]);

  useEffect(() => engineRef.current?.setRoom(room), [room, engineRef]);
  useEffect(() => engineRef.current?.setCars(cars), [cars, engineRef]);
  useEffect(() => engineRef.current?.setRunning(!paused), [paused, engineRef]);

  return <div ref={host} role="img" aria-label="3D showroom" className="absolute inset-0" />;
}
