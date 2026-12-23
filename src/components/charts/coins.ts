// The tray of 100 coins, without any React: who gets how many coins, and where each stack stands.
// World space is x/y on the tray and z up, seen from the 2:1 isometric angle.

export const COINS = 100;
export const PER_STACK = 10;
export const RADIUS = 10;
export const THICKNESS = 2.7;
const PITCH = 23.5;
const MARGIN = 3.5;

export type Stack = { index: number; coins: number; column: number; row: number; x: number; y: number };
export type Point = readonly [number, number];

/** Two decimals keep the paths short and identical on the server and in the browser. */
export const round = (n: number) => Math.round(n * 100) / 100;

export function project(x: number, y: number, z: number): Point {
  return [round((x - y) * Math.SQRT1_2), round((x + y) * Math.SQRT1_2 * 0.5 - z * Math.sqrt(0.75))];
}

/** Shares out 100 coins by largest remainder. Amounts must be positive; the earlier one wins a tie. */
export function allocateCoins(amounts: number[]): number[] {
  const total = amounts.reduce((s, a) => s + a, 0);
  if (total <= 0) return amounts.map(() => 0);
  const exact = amounts.map((a) => (a / total) * COINS);
  const coins = exact.map(Math.floor);
  const left = COINS - coins.reduce((s, c) => s + c, 0);
  exact
    .map((e, i) => ({ i, remainder: e - coins[i] }))
    .sort((a, b) => b.remainder - a.remainder || a.i - b.i)
    .slice(0, left)
    .forEach(({ i }) => coins[i]++);
  return coins;
}

/**
 * Stands the coins on a grid of seats, tallest stacks at the back, so nothing hides behind a taller
 * stack. Stacks come out in paint order, back to front.
 */
export function layoutCoins(coins: number[]) {
  const heights = coins
    .flatMap((n, index) =>
      Array.from({ length: Math.ceil(n / PER_STACK) }, (_, k) => ({ index, coins: Math.min(PER_STACK, n - k * PER_STACK) })),
    )
    .sort((a, b) => b.coins - a.coins || a.index - b.index);
  const columns = Math.max(1, Math.ceil(Math.sqrt(heights.length)));
  const rows = Math.max(1, Math.ceil(heights.length / columns));
  const seats = Array.from({ length: columns * rows }, (_, i) => {
    const column = i % columns;
    const row = Math.floor(i / columns);
    return { column, row, x: MARGIN + PITCH * (column + 0.5), y: MARGIN + PITCH * (row + 0.5) };
  }).sort((a, b) => a.column + a.row - (b.column + b.row) || a.row - b.row);
  const stacks: Stack[] = heights.map((h, i) => ({ ...h, ...seats[i] }));
  return { seats, stacks, width: columns * PITCH + 2 * MARGIN, depth: rows * PITCH + 2 * MARGIN };
}

/**
 * Outline of a rounded slab standing from z0 to z1, grown outwards by `grow`. A circle on the tray
 * always projects to a level 2:1 ellipse, so every corner is an exact arc. Equal heights give a flat outline.
 */
export function slab(width: number, depth: number, corner: number, grow: number, z0: number, z1: number): string {
  const [x0, y0, x1, y1, r] = [-grow, -grow, width + grow, depth + grow, corner + grow];
  const at = (x: number, y: number, z: number, dx = 0) => {
    const [px, py] = project(x, y, z);
    return `${round(px + dx)} ${py}`;
  };
  const arc = `A${r} ${r / 2} 0 0 1 `;
  const left = (z: number) => at(x0 + r, y1 - r, z, -r);
  const right = (z: number) => at(x1 - r, y0 + r, z, r);
  return [
    `M${left(z1)}`,
    `${arc}${at(x0, y1 - r, z1)}L${at(x0, y0 + r, z1)}`,
    `${arc}${at(x0 + r, y0, z1)}L${at(x1 - r, y0, z1)}`,
    `${arc}${right(z1)}L${right(z0)}`,
    `${arc}${at(x1, y0 + r, z0)}L${at(x1, y1 - r, z0)}`,
    `${arc}${at(x1 - r, y1, z0)}L${at(x0 + r, y1, z0)}`,
    `${arc}${left(z0)}Z`,
  ].join("");
}
