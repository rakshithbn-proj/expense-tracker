import { expect, it } from "vitest";
import { frame, STORIES } from "@/components/net-spending-stories";

it("draws all seven stories without a broken number, for short, long and negative amounts", () => {
  expect(STORIES).toHaveLength(7);
  for (const amount of ["₹0", "₹2,600", "−₹400", "₹12,34,567"]) {
    const glyphs = [...amount].map((ch, i) => ({ ch, x: 15 + i * 30, w: 30 }));
    const size = { W: 361, U: 0.72, L: 3, CH: 36, R: glyphs.length * 30, glyphs };
    STORIES.forEach(({ end }, day) => {
      for (let t = 0; t <= end; t += 0.05) {
        const { art, poses } = frame(day, t, size);
        expect(art, `day ${day} at ${t}s`).not.toMatch(/NaN|undefined|Infinity/);
        expect(poses.flat().every(Number.isFinite), `day ${day} at ${t}s`).toBe(true);
      }
    });
  }
});
