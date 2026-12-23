import Link from "next/link";
import { addMonths } from "@/lib/dates";
import { Icon } from "./icon";
import { formatMonth } from "@/lib/format";

// `keep` holds other query parameters to carry across months (e.g. the overview's "why").
export function MonthNav({ month, currentMonth, basePath, startDay, keep = {} }: { month: string; currentMonth: string; startDay: number; basePath: string; keep?: Record<string, string> }) {
  const prev = addMonths(month, -1);
  const next = addMonths(month, 1);
  const link = "inline-flex h-10 w-10 items-center justify-center rounded-[10px] border border-border bg-surface text-muted transition-colors";
  const href = (m: string) => `${basePath}?${new URLSearchParams({ month: m, ...keep })}`;
  return (
    <nav aria-label="Month" className="flex items-center gap-2">
      <Link href={href(prev)} className={link} aria-label={`Previous month, ${formatMonth(prev, startDay)}`}>
        <Icon name="left" />
      </Link>
      <span className="min-w-36 text-center text-sm">{formatMonth(month, startDay)}</span>
      {next <= currentMonth ? (
        <Link href={href(next)} className={link} aria-label={`Next month, ${formatMonth(next, startDay)}`}>
          <Icon name="right" />
        </Link>
      ) : (
        <span className={`${link} opacity-40`} aria-hidden>
          <Icon name="right" />
        </span>
      )}
    </nav>
  );
}
