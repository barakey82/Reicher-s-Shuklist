export const COL_GAP = 3.4;
export const ROW_GAP = 7.4;

export interface GarageLayout {
  spots: { x: number; z: number; row: number }[];
  halfWidth: number;
  front: number;
  back: number;
}

/** Parks n cars in rows facing the entrance, growing wider and deeper together. */
export function layoutFor(n: number): GarageLayout {
  const cols = n <= 3 ? Math.max(n, 1) : Math.min(10, Math.max(3, Math.ceil(Math.sqrt(n * 1.1))));
  const rows = Math.max(1, Math.ceil(n / cols));
  const spots = Array.from({ length: n }, (_, i) => {
    const row = Math.floor(i / cols);
    const inRow = Math.min(cols, n - row * cols);
    return { x: ((i % cols) - (inRow - 1) / 2) * COL_GAP, z: -row * ROW_GAP, row };
  });
  return {
    spots,
    halfWidth: Math.max(6.5, (cols * COL_GAP) / 2 + 3),
    front: 9,
    back: -(rows - 1) * ROW_GAP - 5,
  };
}
