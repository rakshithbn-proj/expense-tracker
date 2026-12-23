import Link from "next/link";
import { formatInr } from "@/lib/format";

export type ShareItem = { key: string; label: string; paise: number; href?: string; detail?: string };

const SHOWN = 7;

function Label({ item }: { item: ShareItem }) {
  if (!item.href) return <span className="min-w-0 truncate">{item.label}</span>;
  return (
    <Link href={item.href} className="min-w-0 truncate hover:underline" title={item.label}>
      {item.label}
    </Link>
  );
}

function Rows({ items, total, max }: { items: ShareItem[]; total: number; max: number }) {
  return (
    <ul className="flex flex-col gap-4">
      {items.map((i) => (
        <li key={i.key}>
          <div className="flex items-baseline justify-between gap-4 text-sm">
            <Label item={i} />
            <span className="shrink-0 tabular-nums">{formatInr(i.paise)}</span>
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-4 text-xs text-muted">
            <span>{i.detail}</span>
            <span className="tabular-nums">{Math.round((i.paise / total) * 1000) / 10}%</span>
          </div>
          <div className="mt-2 h-1 rounded-full bg-track" aria-hidden>
            <div className={`h-full rounded-full ${i.paise === max ? "bg-series-1" : "bg-bar"}`} style={{ width: `${Math.max(1, (i.paise / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

// Each item's share of the positive total, largest first and in the accent. Items at or below zero
// (refunds outweighing spending) have no share, so they are listed underneath instead.
export function ShareList({ items, emptyText = "Nothing to show yet." }: { items: ShareItem[]; emptyText?: string }) {
  const positive = items.filter((i) => i.paise > 0).sort((a, b) => b.paise - a.paise);
  const negative = items.filter((i) => i.paise <= 0);
  if (items.length === 0) return <p className="text-sm text-muted">{emptyText}</p>;
  const total = positive.reduce((s, i) => s + i.paise, 0);
  const max = positive[0]?.paise ?? 0;
  const rest = positive.slice(SHOWN);

  return (
    <div className="flex flex-col gap-4">
      <Rows items={positive.slice(0, SHOWN)} total={total} max={max} />
      {rest.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted">{rest.length} more</summary>
          <div className="mt-4">
            <Rows items={rest} total={total} max={max} />
          </div>
        </details>
      )}
      {negative.length > 0 && (
        <div className="text-xs text-muted">
          <p>Refunds cover the spending here:</p>
          <ul className="mt-1 flex flex-col gap-1">
            {negative.map((i) => (
              <li key={i.key} className="flex justify-between gap-4">
                <Label item={i} />
                <span className="shrink-0 tabular-nums">{formatInr(i.paise)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
