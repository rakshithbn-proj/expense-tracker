"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { allocateCoins, layoutCoins, project, RADIUS, round, slab, THICKNESS, type Stack } from "./coins";
import { formatInr } from "@/lib/format";

export type CategoryItem = { key: string; label: string; paise: number; href: string; detail?: string };

// What is under the pointer or focus. Kept after leaving, so the stacks settle outwards from the same place.
type Picked = { on: boolean; index: number; stack?: number };

const SHOWN = 7;
const LIFT = 7;
// The tray: how wide its rim is, how high it stands over the floor, how far the foot goes below.
const RIM = 3;
const WALL = 2.5;
const FOOT = 5;
const STEP_MS = 40;
const MOTION = "duration-700 ease-[cubic-bezier(.32,.72,0,1)] motion-reduce:transition-none";
const RISE = round(THICKNESS * Math.sqrt(0.75));
const R = RADIUS;

// The six largest have their own colour, in fixed order; the rest share one.
const COLOURS = ["var(--data-1)", "var(--data-2)", "var(--data-3)", "var(--data-4)", "var(--data-5)", "var(--data-6)", "var(--data-other)"];
const colourOf = (index: number) => Math.min(index, COLOURS.length - 1);

const share = (paise: number, total: number) => `${Math.round((paise / total) * 1000) / 10}%`;

const ellipse = (r: number, y: number) => `M${-r} ${y}A${r} ${r / 2} 0 0 1 ${r} ${y}A${r} ${r / 2} 0 0 1 ${-r} ${y}Z`;
// A cylinder seen from above: back of the top edge, right side, front of the foot, left side.
const cylinder = (top: number, foot: number) => `M${-R} ${top}A${R} ${R / 2} 0 0 1 ${R} ${top}V${foot}A${R} ${R / 2} 0 0 1 ${-R} ${foot}Z`;
const frontArc = (y: number) => `M${-R} ${y}A${R} ${R / 2} 0 0 0 ${R} ${y}`;
const spot = (radius: number, angle: number, y: number) => `${round(radius * Math.cos(angle))} ${round(y + (radius / 2) * Math.sin(angle))}`;

// The milled edge: short upright cuts, closer together towards the sides as they turn away.
const REEDS = Array.from({ length: 21 }, (_, i) => ((i + 1) / 22) * Math.PI);
const reeds = (top: number) => REEDS.map((a) => `M${spot(R, a, top + 0.7)}v${round(RISE - 1.2)}`).join("");

// The struck star: every ray has a lit half and a shaded half.
const RAYS = 8;
const facets = (y: number, side: 1 | -1) =>
  Array.from({ length: RAYS }, (_, i) => (i / RAYS) * 2 * Math.PI)
    .map((a) => `M0 ${y}L${spot(6, a, y)}L${spot(2.6, a + (side * Math.PI) / RAYS, y)}Z`)
    .join("");

function Coins({ stack, id }: { stack: Stack; id: string }) {
  const tops = Array.from({ length: stack.coins }, (_, i) => round(-(i + 1) * RISE));
  const top = tops[tops.length - 1];
  const colour = colourOf(stack.index);
  const seams = tops.slice(0, -1).map(frontArc).join("");
  return (
    <g fill="none">
      <path d={cylinder(top, 0)} fill={`url(#${id}-side-${colour})`} />
      <path d={tops.map(reeds).join("")} stroke="black" strokeOpacity={0.16} strokeWidth={0.35} />
      <path d={seams} stroke="black" strokeOpacity={0.5} strokeWidth={0.45} />
      <path d={seams} transform="translate(0 .42)" stroke="white" strokeOpacity={0.3} strokeWidth={0.3} />
      <path d={ellipse(R, top)} fill={`url(#${id}-face-${colour})`} />
      <path d={ellipse(8.7, top)} stroke="black" strokeOpacity={0.28} strokeWidth={0.3} />
      <path d={ellipse(7.6, top)} stroke="white" strokeOpacity={0.55} strokeWidth={0.55} strokeLinecap="round" pathLength={36} strokeDasharray="0 1" strokeDashoffset={-0.5} />
      <path d={facets(top, 1)} fill="white" fillOpacity={0.42} />
      <path d={facets(top, -1)} fill="black" fillOpacity={0.24} />
      <path d={frontArc(top)} stroke="white" strokeOpacity={0.6} strokeWidth={0.4} />
      <path d={cylinder(top, 0)} stroke="var(--hairline-edge)" strokeWidth={0.32} />
    </g>
  );
}

function Tray({ coins, pick, onPick, onLeave }: { coins: number[]; pick: Picked; onPick: (index: number, stack: number) => void; onLeave: () => void }) {
  const id = useId();
  const { seats, stacks, width, depth } = layoutCoins(coins);
  // A category too small for a coin has nothing to lift, so the tray stays as it is.
  const lifting = pick.on && coins[pick.index] > 0;
  const origin = stacks[pick.stack ?? stacks.findIndex((s) => s.index === pick.index)] ?? stacks[0];
  const right = project(width, 0, 0)[0] + RIM + 1;
  const left = project(0, depth, 0)[0] - RIM - 1;
  const top = Math.min(...stacks.map((s) => project(s.x, s.y, s.coins * THICKNESS)[1])) - R / 2 - LIFT - 1;
  const bottom = project(width, depth, -FOOT)[1] + 1;

  return (
    <svg viewBox={[left, top, right - left, bottom - top].map(round).join(" ")} className="mt-4 block h-auto w-full" aria-hidden>
      <defs>
        {COLOURS.map((c, i) => (
          <linearGradient key={c} id={`${id}-side-${i}`}>
            <stop offset="0" style={{ stopColor: `color-mix(in oklab, ${c} 82%, black)` }} />
            <stop offset="0.28" style={{ stopColor: `color-mix(in oklab, ${c} 86%, white)` }} />
            <stop offset="0.6" style={{ stopColor: c }} />
            <stop offset="1" style={{ stopColor: `color-mix(in oklab, ${c} 68%, black)` }} />
          </linearGradient>
        ))}
        {COLOURS.map((c, i) => (
          <linearGradient key={c} id={`${id}-face-${i}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" style={{ stopColor: `color-mix(in oklab, ${c} 66%, white)` }} />
            <stop offset="0.55" style={{ stopColor: `color-mix(in oklab, ${c} 92%, white)` }} />
            <stop offset="1" style={{ stopColor: `color-mix(in oklab, ${c} 88%, black)` }} />
          </linearGradient>
        ))}
        <clipPath id={`${id}-well`}>
          <path d={slab(width, depth, 9, 0, WALL, WALL)} />
        </clipPath>
      </defs>

      <path d={slab(width, depth, 9, RIM, -FOOT, WALL)} fill="var(--hairline-plate)" stroke="var(--hairline-edge)" strokeWidth={0.5} />
      <path d={slab(width, depth, 9, RIM - 0.8, WALL, WALL)} fill="none" stroke="var(--hairline-lo)" strokeWidth={0.4} />
      <path d={slab(width, depth, 9, 0, WALL, WALL)} fill="color-mix(in oklab, var(--hairline-lo) 60%, var(--hairline-plate))" stroke="var(--hairline-mid)" strokeWidth={0.4} />
      <g clipPath={`url(#${id}-well)`}>
        <path d={slab(width, depth, 9, 0, 0, 0)} fill="color-mix(in oklab, var(--hairline-lo) 22%, var(--hairline-plate))" stroke="var(--hairline-lo)" strokeWidth={0.4} />
      </g>
      {seats.map((s) => {
        const [x, y] = project(s.x, s.y, 0);
        return (
          <path
            key={`${s.column},${s.row}`}
            d={ellipse(R + 0.7, 0)}
            transform={`translate(${x} ${y})`}
            fill="color-mix(in oklab, var(--hairline-lo) 45%, var(--hairline-plate))"
            stroke="var(--hairline-mid)"
            strokeWidth={0.35}
          />
        );
      })}

      {stacks.map((s) => {
        const [x, y] = project(s.x, s.y, 0);
        const chosen = lifting && s.index === pick.index;
        const delay = `${Math.round(Math.hypot(s.column - origin.column, s.row - origin.row) * STEP_MS)}ms`;
        return (
          <g key={`${s.column},${s.row}`} transform={`translate(${x} ${y})`}>
            <g className={`transition-transform ${MOTION}`} style={{ transform: `translateY(${chosen ? -LIFT : 0}px)`, transitionDelay: delay }}>
              <Coins stack={s} id={id} />
              {/* Dims with the card's own colour, so a dimmed stack stays solid. */}
              <path
                d={cylinder(round(-s.coins * RISE), 0)}
                fill="var(--hairline-plate)"
                stroke="var(--hairline-plate)"
                strokeWidth={0.5}
                className={`transition-opacity ${MOTION}`}
                style={{ opacity: lifting && !chosen ? 0.72 : 0, transitionDelay: delay }}
              />
            </g>
          </g>
        );
      })}

      {/* Pointer targets keep the resting shape, so a lifting stack never slips from under the pointer. */}
      <g fill="transparent" onPointerLeave={(e) => e.pointerType !== "touch" && onLeave()}>
        <path d={slab(width, depth, 9, RIM, -FOOT, WALL)} onPointerDown={onLeave} />
        {stacks.map((s, i) => {
          const [x, y] = project(s.x, s.y, 0);
          return (
            <path
              key={`${s.column},${s.row}`}
              d={cylinder(round(-s.coins * RISE), 0)}
              transform={`translate(${x} ${y})`}
              onPointerEnter={() => onPick(s.index, i)}
              data-category={s.index}
            />
          );
        })}
      </g>
    </svg>
  );
}

// Where the month's money went, as a tray of 100 coins next to the list of categories. Categories at or
// below zero (refunds outweighing spending) have no share, so they get no coins and are listed underneath.
export function CategoryCoins({ items, emptyText = "Nothing to show yet." }: { items: CategoryItem[]; emptyText?: string }) {
  const [pick, setPick] = useState<Picked>({ on: false, index: 0 });
  if (items.length === 0) return <p className="text-sm text-muted">{emptyText}</p>;

  const positive = items.filter((i) => i.paise > 0).sort((a, b) => b.paise - a.paise);
  const negative = items.filter((i) => i.paise <= 0);
  const total = positive.reduce((s, i) => s + i.paise, 0);
  const coins = allocateCoins(positive.map((i) => i.paise));
  const chosen = pick.on ? positive[pick.index] : undefined;
  const choose = (index: number, stack?: number) => setPick({ on: true, index, stack });
  const leave = () => setPick((p) => ({ ...p, on: false }));

  const rows = (start: number, end?: number) => (
    <ul className="-mx-2">
      {positive.slice(start, end).map((item, i) => {
        const index = start + i;
        return (
          <li
            key={item.key}
            className={`flex gap-3 rounded-lg px-2 py-2.5 transition-colors ${chosen === item ? "bg-raised" : ""}`}
            onPointerEnter={() => choose(index)}
            onPointerLeave={(e) => e.pointerType !== "touch" && leave()}
            onFocus={() => choose(index)}
            onBlur={leave}
          >
            <span className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ background: COLOURS[colourOf(index)] }} aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-4 text-sm">
                <Link href={item.href} className="min-w-0 truncate hover:underline" title={item.label}>
                  {item.label}
                </Link>
                <span className="shrink-0 tabular-nums">{formatInr(item.paise)}</span>
              </div>
              <div className="mt-0.5 flex items-baseline justify-between gap-4 text-xs text-muted">
                <span>{item.detail}</span>
                <span className="tabular-nums">{share(item.paise, total)}</span>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className={positive.length > 0 ? "grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-center lg:gap-12" : ""}>
      {positive.length > 0 && (
        <figure className="mx-auto w-full max-w-xl">
          <div className="flex items-end justify-between gap-4">
            <div className="min-w-0">
              <div className="truncate text-sm text-muted">{chosen ? chosen.label : "All categories"}</div>
              <div className="mt-1 text-3xl leading-none tracking-[-0.02em] tabular-nums">{formatInr(chosen ? chosen.paise : total)}</div>
            </div>
            {chosen && <div className="shrink-0 text-3xl leading-none tracking-[-0.02em] tabular-nums text-muted">{share(chosen.paise, total)}</div>}
          </div>
          <Tray coins={coins} pick={pick} onPick={choose} onLeave={leave} />
          <figcaption className="mt-3 text-center text-xs text-muted">Each coin is about 1% of spending</figcaption>
        </figure>
      )}
      <div className="flex min-w-0 flex-col gap-4">
        {rows(0, SHOWN)}
        {positive.length > SHOWN && (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted">{positive.length - SHOWN} more</summary>
            <div className="mt-2">{rows(SHOWN)}</div>
          </details>
        )}
        {negative.length > 0 && (
          <div className="text-xs text-muted">
            <p>Refunds cover the spending here:</p>
            <ul className="mt-1 flex flex-col gap-1">
              {negative.map((i) => (
                <li key={i.key} className="flex justify-between gap-4">
                  <Link href={i.href} className="min-w-0 truncate hover:underline" title={i.label}>
                    {i.label}
                  </Link>
                  <span className="shrink-0 tabular-nums">{formatInr(i.paise)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
