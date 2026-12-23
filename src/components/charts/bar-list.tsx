import Link from "next/link";
import { formatInr } from "@/lib/format";

export type BarItem = { key: string; label: string; paise: number; href?: string; detail?: string };

// Single-series horizontal bars, the largest in the accent and the rest neutral.
// Negative values (net refunds) are listed with their value but draw no bar.
export function BarList({ items, emptyText = "Nothing to show yet." }: { items: BarItem[]; emptyText?: string }) {
  if (items.length === 0) return <p className="text-sm text-muted">{emptyText}</p>;
  const max = Math.max(...items.map((i) => i.paise), 1);
  return (
    <ul className="flex flex-col gap-4">
      {items.map((item) => {
        const width = item.paise > 0 ? Math.max(1.5, (item.paise / max) * 100) : 0;
        const label = (
          <span className="truncate" title={item.label}>
            {item.label}
          </span>
        );
        return (
          <li key={item.key}>
            <div className="mb-2 flex items-baseline justify-between gap-3 text-sm">
              {item.href ? (
                <Link href={item.href} className="min-w-0 truncate hover:underline">
                  {label}
                </Link>
              ) : (
                label
              )}
              <span className="shrink-0 tabular-nums">{formatInr(item.paise)}</span>
            </div>
            <div className="h-1 w-full rounded-full bg-track" aria-hidden>
              <div
                className={`h-full rounded-full ${item.paise === max ? "bg-series-1" : "bg-bar"}`}
                style={{ width: `${width}%` }}
              />
            </div>
            {item.detail && <div className="mt-1 text-xs text-muted">{item.detail}</div>}
          </li>
        );
      })}
    </ul>
  );
}
