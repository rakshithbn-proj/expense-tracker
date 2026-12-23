"use client";

import { useState } from "react";
import { useContainerWidth } from "./use-width";
import { formatInr, formatInrCompact } from "@/lib/format";

export type Column = { label: string; paise: number; detail?: string };

const H = 184;
const PAD = { top: 22, right: 8, bottom: 24, left: 52 };
// Narrower bands than this are drawn as flat bars.
const MIN_PILLAR_BAND = 32;

// The front face alone shows the value. The top and side go back up and to the right, and fade towards the card.
// Callers keep depth within the height, so a small value never looks taller than it is.
function Pillar({ x, top, base, width, depth, tone, edge }: { x: number; top: number; base: number; width: number; depth: number; tone: string; edge: string }) {
  const right = x + width;
  const back = right + depth;
  const rise = depth / 2;
  const r = depth * 0.3;
  const face = (percent: number) => `color-mix(in oklab, ${tone} ${percent}%, var(--hairline-plate))`;
  const outline = `M${x},${base} V${top} l${depth},${-rise} H${back - r} q${r},0 ${r},${r} V${base - rise} L${right},${base} Z`;
  return (
    <g strokeLinejoin="round">
      <path d={outline} fill={face(25)} />
      <path d={`M${x},${top} l${depth},${-rise} H${back - r} L${right},${top} Z`} fill={face(45)} />
      <rect x={x} y={top} width={width} height={base - top} fill={tone} />
      <path d={outline} fill="none" stroke={edge} />
    </g>
  );
}

function FlatBar({ x, top, base, width, tone, edge }: { x: number; top: number; base: number; width: number; tone: string; edge: string }) {
  const right = x + width;
  const r = Math.min(3, base - top, width / 2);
  return (
    <path
      d={`M${x},${base} V${top + r} Q${x},${top} ${x + r},${top} H${right - r} Q${right},${top} ${right},${top + r} V${base} Z`}
      fill={tone}
      stroke={edge}
    />
  );
}

// Single-series columns from a zero baseline. Each column is its own hover/focus target.
// Only the largest value is in the accent and labelled; the table has the rest.
export function ColumnChart({ columns, caption }: { columns: Column[]; caption: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const [wrapRef, W] = useContainerWidth<HTMLDivElement>(640);
  const max = Math.max(...columns.map((c) => c.paise), 1);
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const band = innerW / Math.max(columns.length, 1);
  const depth = band >= MIN_PILLAR_BAND ? Math.min(10, band * 0.18) : 0;
  const barW = Math.min(24, band * (depth ? 0.5 : 0.6));
  // Thin out axis labels when bands are narrower than a label; tooltip and table keep every value.
  const labelStep = Math.max(1, Math.ceil(44 / band));
  const peak = columns.reduce((best, c, i) => (c.paise > columns[best].paise ? i : best), 0);
  const base = PAD.top + innerH;
  const y = (v: number) => base - (Math.max(0, v) / max) * innerH;

  return (
    <figure>
      <div className="relative" ref={wrapRef}>
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block max-w-full" role="img" aria-label={caption}>
          <line x1={PAD.left} x2={W - PAD.right} y1={base} y2={base} stroke="var(--axis)" strokeWidth={1} />
          <text x={PAD.left - 8} y={PAD.top} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--muted)">
            {formatInrCompact(max)}
          </text>
          {columns.map((c, i) => {
            const cx = PAD.left + band * i + band / 2;
            const top = y(c.paise);
            const tone = i === peak ? "var(--series-1)" : "var(--bar)";
            const bar = { x: cx - (barW + depth) / 2, top, base, width: barW, tone };
            return (
              <g
                key={c.label}
                tabIndex={0}
                role="graphics-symbol"
                aria-label={`${c.label}: ${formatInr(c.paise)}`}
                onPointerEnter={() => setHover(i)}
                onPointerLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                className="outline-none"
              >
                <rect x={PAD.left + band * i} y={PAD.top} width={band} height={innerH} fill="transparent" />
                {top < base && (
                  <g
                    opacity={hover === null || hover === i ? 1 : 0.45}
                    className="transition-opacity duration-200 motion-reduce:transition-none"
                  >
                    {depth ? (
                      <Pillar {...bar} depth={Math.min(depth, base - top)} edge={hover === i ? "var(--hairline-hi)" : tone} />
                    ) : (
                      <FlatBar {...bar} edge={hover === i ? "var(--hairline-hi)" : "none"} />
                    )}
                  </g>
                )}
                {i === peak && c.paise > 0 && (
                  <text x={cx} y={top - depth / 2 - 6} textAnchor="middle" fontSize={11} fill="var(--foreground)" className="tabular-nums">
                    {formatInrCompact(c.paise)}
                  </text>
                )}
                {i % labelStep === 0 && (
                  <text x={cx} y={H - 6} textAnchor="middle" fontSize={11} fill="var(--muted)">
                    {c.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {hover !== null && (
          <div
            className="pointer-events-none absolute top-0 rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-[0_8px_24px_rgba(0,0,0,0.12)]"
            style={{
              left: `${((PAD.left + band * hover + band / 2) / W) * 100}%`,
              transform: hover > columns.length / 2 ? "translateX(calc(-100% - 8px))" : "translateX(8px)",
            }}
          >
            <strong className="tabular-nums">{formatInr(columns[hover].paise)}</strong>
            <span className="ml-2 text-muted">{columns[hover].label}</span>
            {columns[hover].detail && <div className="text-muted">{columns[hover].detail}</div>}
          </div>
        )}
      </div>
      <figcaption className="sr-only">{caption}</figcaption>
      <details className="mt-2 text-xs">
        <summary className="cursor-pointer text-muted">Show as table</summary>
        <table className="mt-2 w-full text-left tabular-nums">
          <tbody>
            {columns.map((c) => (
              <tr key={c.label} className="border-t border-border">
                <td className="py-1 pr-3">{c.label}</td>
                <td className="py-1 pr-3">{formatInr(c.paise)}</td>
                {c.detail && <td className="py-1 text-muted">{c.detail}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
