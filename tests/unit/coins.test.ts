import { describe, expect, it } from "vitest";
import { allocateCoins, layoutCoins, project, slab } from "@/components/charts/coins";

const sum = (ns: number[]) => ns.reduce((s, n) => s + n, 0);

describe("allocateCoins", () => {
  it("always hands out exactly 100 coins", () => {
    for (const amounts of [[1], [1, 1, 1], [790, 90, 60, 40, 20], [5, 4, 3, 2, 1, 1, 1], Array(150).fill(7)]) {
      expect(sum(allocateCoins(amounts))).toBe(100);
    }
  });

  it("gives spare coins to the largest remainders, then to the earlier item", () => {
    expect(allocateCoins([785, 92, 123])).toEqual([79, 9, 12]);
    expect(allocateCoins([1, 1, 1])).toEqual([34, 33, 33]);
  });

  it("gives nothing to an item too small for a coin, or when nothing was spent", () => {
    expect(allocateCoins([9990, 10])).toEqual([100, 0]);
    expect(allocateCoins([])).toEqual([]);
    expect(allocateCoins([0, 0])).toEqual([0, 0]);
  });
});

describe("layoutCoins", () => {
  it("builds stacks of at most ten", () => {
    const { stacks } = layoutCoins([79, 9, 12, 0]);
    const of = (index: number) => stacks.filter((s) => s.index === index).map((s) => s.coins);
    expect(of(0)).toEqual([10, 10, 10, 10, 10, 10, 10, 9]);
    expect(of(1)).toEqual([9]);
    expect(of(2)).toEqual([10, 2]);
    expect(of(3)).toEqual([]);
  });

  it("gives every stack its own seat, back to front and never taller than the ones behind", () => {
    for (const coins of [[100], [40, 25, 12, 8, 6, 5, 3, 1], Array(100).fill(1)]) {
      const { stacks, seats } = layoutCoins(coins);
      expect(seats.length).toBeGreaterThanOrEqual(stacks.length);
      expect(new Set(stacks.map((s) => `${s.column},${s.row}`)).size).toBe(stacks.length);
      for (let i = 1; i < stacks.length; i++) {
        expect(stacks[i].coins).toBeLessThanOrEqual(stacks[i - 1].coins);
        expect(stacks[i].column + stacks[i].row).toBeGreaterThanOrEqual(stacks[i - 1].column + stacks[i - 1].row);
      }
    }
  });
});

describe("projection", () => {
  it("keeps the 2:1 view", () => {
    const [x, y] = project(10, 0, 0);
    expect(x / y).toBeCloseTo(2, 2);
    expect(project(5, 5, 0)[0]).toBe(0);
  });

  it("draws a closed outline without invalid numbers", () => {
    expect(slab(100, 80, 8, 2, -3, 0)).toMatch(/^M.*Z$/);
    expect(slab(100, 80, 8, 2, -3, 0)).not.toContain("NaN");
  });
});
