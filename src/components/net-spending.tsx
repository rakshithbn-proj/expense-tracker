"use client";

import { useEffect, useRef } from "react";

// The big figure. Tapping it plays the story of the day (0 = Sunday), then the plain number returns.
export function NetSpending({ amount, day }: { amount: string; day: number }) {
  const button = useRef<HTMLButtonElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const raf = useRef(0);

  function rest() {
    cancelAnimationFrame(raf.current);
    delete button.current?.dataset.playing;
    svg.current?.firstElementChild?.replaceChildren();
    button.current?.querySelectorAll("span").forEach((el) => el.style.removeProperty("transform"));
  }

  // Another month or "why" changes the digits, so stop a story that was measured for the old ones.
  useEffect(() => rest, [amount]);

  async function play() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const { STORIES, frame } = await import("./net-spending-stories");
    if (!button.current || !svg.current) return;
    rest();

    const box = svg.current.getBoundingClientRect();
    const fontSize = parseFloat(getComputedStyle(button.current).fontSize);
    const digits = [...button.current.querySelectorAll("span")];
    const glyphs = digits.map((el) => {
      const r = el.getBoundingClientRect();
      return { ch: el.textContent, x: r.left - box.left + r.width / 2, w: r.width };
    });
    const last = glyphs[glyphs.length - 1];
    const U = fontSize / 72;
    const size = { W: box.width, U, L: 4 * U, CH: fontSize * 0.7, R: last.x + last.w / 2, glyphs };
    const art = svg.current.firstElementChild!;
    art.setAttribute("transform", `translate(0 ${fontSize * 0.84})`);
    button.current.dataset.playing = "";

    let start: number | undefined;
    const tick = (now: number) => {
      start ??= now;
      const t = (now - start) / 1000;
      if (t >= STORIES[day].end) return rest();
      const { art: markup, poses } = frame(day, t, size);
      art.innerHTML = markup;
      poses.forEach(([x, y, r, sx, sy], i) => {
        digits[i].style.transform = `translate(${x}px,${y}px) rotate(${r}deg) scale(${sx},${sy})`;
      });
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  }

  return (
    // The gutter is part of the button so that art leaving the page is clipped at its edge, not at the digits.
    <button
      ref={button}
      type="button"
      onClick={play}
      aria-label={`${amount}, play today’s animation`}
      className="relative -mx-4 mt-2 block w-[calc(100%+2rem)] cursor-pointer touch-manipulation overflow-x-clip whitespace-nowrap px-4 text-left text-[52px] leading-none tracking-[-0.03em] tabular-nums md:text-7xl md:leading-none"
      data-testid="net-spending"
    >
      <svg ref={svg} aria-hidden className="story-art pointer-events-none absolute inset-x-4 inset-y-0 h-full w-[calc(100%-2rem)] overflow-visible">
        <g />
      </svg>
      {[...amount].map((ch, i) => (
        <span key={i} className="relative inline-block origin-[50%_84%]">
          {ch}
        </span>
      ))}
    </button>
  );
}
