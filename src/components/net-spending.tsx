"use client";

import { useEffect, useRef } from "react";
import { istDate } from "@/lib/dates";

const REST_MS = 5000;

// The big figure. The story of the day plays when the page opens, then again after each rest, for as long as it's open.
export function NetSpending({ amount }: { amount: string }) {
  const figure = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);

  // Another month or "why" changes the digits, so the story starts over for the new ones.
  useEffect(() => {
    const el = figure.current!;
    const box = svg.current!;
    const art = box.firstElementChild!;
    const digits = [...el.querySelectorAll("span")];
    let stopped = false;
    let raf = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function rest() {
      art.replaceChildren();
      digits.forEach((d) => d.style.removeProperty("transform"));
    }

    import("./net-spending-stories").then(({ STORIES, frame }) => {
      function play() {
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
          timer = setTimeout(play, REST_MS);
          return;
        }
        const day = new Date(istDate(new Date())).getUTCDay();
        const { left, width } = box.getBoundingClientRect();
        const fontSize = parseFloat(getComputedStyle(el).fontSize);
        const glyphs = digits.map((d) => {
          const r = d.getBoundingClientRect();
          return { ch: d.textContent, x: r.left - left + r.width / 2, w: r.width };
        });
        const last = glyphs[glyphs.length - 1];
        const U = fontSize / 72;
        const size = { W: width, U, L: 4 * U, CH: fontSize * 0.7, R: last.x + last.w / 2, glyphs };
        art.setAttribute("transform", `translate(0 ${fontSize * 0.84})`);

        let start: number | undefined;
        const tick = (now: number) => {
          start ??= now;
          const t = (now - start) / 1000;
          if (t >= STORIES[day].end) {
            rest();
            timer = setTimeout(play, REST_MS);
            return;
          }
          const { art: markup, poses } = frame(day, t, size);
          art.innerHTML = markup;
          poses.forEach(([x, y, r, sx, sy], i) => {
            digits[i].style.transform = `translate(${x}px,${y}px) rotate(${r}deg) scale(${sx},${sy})`;
          });
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      }
      if (!stopped) play();
    });

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      rest();
    };
  }, [amount]);

  return (
    // The gutter is part of the figure so that art leaving the page is clipped at its edge, not at the digits.
    <div
      ref={figure}
      role="img"
      aria-label={amount}
      className="relative -mx-4 mt-5 overflow-x-clip whitespace-nowrap px-4 text-[52px] leading-none tracking-[-0.03em] tabular-nums md:text-7xl md:leading-none"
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
    </div>
  );
}
