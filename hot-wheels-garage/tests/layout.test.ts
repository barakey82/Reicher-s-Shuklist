import { expect, test } from 'vitest';
import { layoutFor } from '../src/three/layout';

test.each([0, 1, 3, 4, 17, 60, 250])('%i cars all get their own spot inside the room', (n) => {
  const { spots, halfWidth, front, back } = layoutFor(n);
  expect(spots).toHaveLength(n);
  expect(new Set(spots.map((s) => `${s.x},${s.z}`)).size).toBe(n);
  for (const s of spots) {
    expect(Math.abs(s.x)).toBeLessThan(halfWidth - 1.5);
    expect(s.z).toBeGreaterThan(back + 3);
    expect(s.z).toBeLessThan(front - 3);
  }
});
