import { useEffect, useRef, useState } from 'react';

const REACH = 44;

export function Joystick({ onMove }: { onMove: (x: number, y: number) => void }) {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const move = useRef(onMove);
  move.current = onMove;

  useEffect(() => () => move.current(0, 0), []);

  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    let x = e.clientX - box.left - box.width / 2;
    let y = e.clientY - box.top - box.height / 2;
    const over = Math.hypot(x, y) / REACH;
    if (over > 1) {
      x /= over;
      y /= over;
    }
    setKnob({ x, y });
    onMove(x / REACH, -y / REACH);
  };
  const release = () => {
    setKnob({ x: 0, y: 0 });
    onMove(0, 0);
  };

  return (
    <div
      role="application"
      aria-label="Walk joystick"
      className="absolute bottom-3 left-4 size-36 touch-none rounded-full border-2 border-line bg-panel/75"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag(e);
      }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && drag(e)}
      onPointerUp={release}
      onPointerCancel={release}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="track-slab absolute top-1/2 left-1/2 -mt-8 -ml-8 size-16 rounded-full" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}
