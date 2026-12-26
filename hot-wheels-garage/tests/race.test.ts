import { expect, test } from 'vitest';
import { newRacer, rivalBoost, stepRacer, type RaceEvent } from '../src/three/raceSim';
import { raceCircuit } from '../src/three/track';

const track = raceCircuit();
const drive = (boost: (s: number) => boolean, seconds: number, tune = 1) => {
  const r = newRacer(0, tune);
  const events: RaceEvent[] = [];
  for (let t = 0; t < seconds; t += 1 / 60) {
    const e = stepRacer(r, track, boost(track.wrap(r.s)), 1 / 60);
    if (e) events.push(e);
  }
  return { r, events };
};

test('the circuit joins up and every frame is square', () => {
  const [a, b] = [track.at(0), track.at(track.length - 0.001)];
  expect(a.pos.distanceTo(b.pos)).toBeLessThan(0.05);
  expect(a.dir.dot(b.dir)).toBeGreaterThan(0.99);
  for (let s = 0; s < track.length; s += 0.5) {
    const f = track.at(s);
    expect(Math.abs(f.dir.dot(f.up))).toBeLessThan(0.03);
    expect(f.up.length()).toBeCloseTo(1);
  }
});

test('without boost the car cannot get round the loop', () => {
  expect(drive(() => false, 20).r.loops).toBe(0);
});

test('boosting into the loop gets round it, for slow and fast cars', () => {
  for (const tune of [0.95, 1, 1.05]) {
    const { r, events } = drive((s) => s > track.marks.loopIn - 14 && s < track.marks.loopIn + 14, 25, tune);
    expect(r.loops).toBeGreaterThanOrEqual(2);
    expect(events).not.toContain('fall');
  }
});

test('running out of speed near the top drops the car, and it can try again', () => {
  // Boost only until just before the loop: fast enough to climb, not to stay on
  const found = [2, 4, 6, 8, 10, 12].some((run) => drive((s) => s > track.marks.loopIn - run && s < track.marks.loopIn, 12).events.includes('fall'));
  expect(found).toBe(true);
});

test('the rival finishes three laps without falling', () => {
  const [rival, player] = [newRacer(), newRacer()];
  let t = 0;
  for (; t < 90 && rival.s < track.length * 3; t += 1 / 60) stepRacer(rival, track, rivalBoost(rival, player, track, 3), 1 / 60);
  expect(rival.falls).toBe(0);
  expect(t).toBeLessThan(45);
  expect(t).toBeGreaterThan(20);
});
