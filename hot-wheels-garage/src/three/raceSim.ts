import type { Track } from './track';

// The race rules, kept apart from drawing so they can be tested. Speed comes
// from real energy: gravity slows a car going up the loop, and at the top it
// needs enough speed to stay pressed against the track.

export const GRAVITY = 14;
export const CRUISE = 13;
const MOTOR = 7;
const BOOST = 17;
const TOP = 27;

export interface Racer {
  /** Distance driven since the start line; laps are this divided by the length. */
  s: number;
  v: number;
  /** Boost fuel, 0 to 1. */
  fuel: number;
  empty: boolean;
  boosting: boolean;
  /** Seconds left lying on the floor after falling out of the loop. */
  fallen: number;
  falls: number;
  loops: number;
  /** Small per-car advantage, about 0.95 to 1.05. */
  tune: number;
}

export type RaceEvent = 'loop' | 'fall' | null;

export const FALL_TIME = 1.5;

export const newRacer = (s = 0, tune = 1): Racer => ({ s, v: 0, fuel: 1, empty: false, boosting: false, fallen: 0, falls: 0, loops: 0, tune });

export function stepRacer(r: Racer, track: Track, wantBoost: boolean, dt: number): RaceEvent {
  const { loopIn, loopOut } = track.marks;
  if (r.fallen > 0) {
    r.boosting = false;
    r.fallen -= dt;
    if (r.fallen <= 0) {
      r.fallen = 0;
      r.s = Math.floor(r.s / track.length) * track.length + loopIn - 17;
      r.v = CRUISE * 0.7;
      r.fuel = Math.max(r.fuel, 0.75); // always enough to make it next time
      r.empty = false;
    }
    return null;
  }
  r.boosting = wantBoost && !r.empty && r.fuel > 0;
  if (r.boosting) {
    r.fuel = Math.max(0, r.fuel - 0.3 * dt);
    if (r.fuel === 0) r.empty = true;
  } else {
    r.fuel = Math.min(1, r.fuel + 0.2 * dt);
    if (r.fuel > 0.2) r.empty = false;
  }

  const frame = track.at(r.s);
  const goal = (r.boosting ? TOP : CRUISE) * r.tune;
  let a = -GRAVITY * frame.dir.y;
  if (r.v < goal) a += r.boosting ? BOOST : MOTOR * Math.max(0, 1 - Math.max(0, frame.dir.y) * 3); // only boost climbs
  else a -= (r.v - goal) * 0.9 + 0.5;
  r.v = Math.max(-6, r.v + a * dt);

  const before = r.s;
  r.s += r.v * dt;
  const lap = Math.floor(before / track.length) * track.length;
  const here = before - lap;
  if (here > loopIn && here < loopOut) {
    // Not enough speed to be pressed against the ceiling: it drops off
    const grip = r.v * r.v * track.bend(before) + GRAVITY * frame.up.y;
    if (frame.up.y < -0.05 && grip < 0) {
      r.fallen = FALL_TIME;
      r.falls++;
      return 'fall';
    }
  }
  if (here < loopOut && r.s - lap >= loopOut) {
    r.loops++;
    return 'loop';
  }
  return null;
}

/** The computer driver: always clears the loop, and keeps the race close. */
export function rivalBoost(rival: Racer, player: Racer, track: Track, laps: number) {
  const here = track.wrap(rival.s);
  const { loopIn, loopOut } = track.marks;
  if (here > loopIn - 15 && here < loopIn + (loopOut - loopIn) * 0.5) return true;
  if (here > loopIn - 26 && here < loopIn) return false; // saves fuel for the loop
  const lead = rival.s - player.s;
  const lastLap = rival.s > track.length * (laps - 1);
  return lead < (lastLap ? -4 : 2) && rival.fuel > 0.6;
}
