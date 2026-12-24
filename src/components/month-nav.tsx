import Link from "next/link";
import { addDays, addMonths, monthRange } from "@/lib/dates";
import { Icon } from "./icon";
import { formatDayShort, formatMonth } from "@/lib/format";

// `keep` holds other query parameters to carry across months (e.g. the overview's "why").
export function MonthNav({ month, currentMonth, basePath, startDay, keep = {} }: { month: string; currentMonth: string; startDay: number; basePath: string; keep?: Record<string, string> }) {
  const prev = addMonths(month, -1);
  const next = addMonths(month, 1);
  const link = "inline-flex h-10 w-10 items-center justify-center rounded-[10px] text-muted transition-colors";
  // Within the last year "12 Dec – 11 Jan" is clear without the years, and it fits beside the title on a phone.
  const { start, end } = monthRange(month, startDay);
  const label = startDay === 1 || month <= addMonths(currentMonth, -12) ? formatMonth(month, startDay) : `${formatDayShort(start)} – ${formatDayShort(addDays(end, -1))}`;
  const href = (m: string) => `${basePath}?${new URLSearchParams({ month: m, ...keep })}`;
  return (
    <nav aria-label="Month" className="-mr-2.5 flex items-center">
      <Link href={href(prev)} className={`${link} hover:bg-raised hover:text-foreground`} aria-label={`Previous month, ${formatMonth(prev, startDay)}`}>
        <Icon name="left" />
      </Link>
      <span className="text-center text-sm tabular-nums">{label}</span>
      {next <= currentMonth ? (
        <Link href={href(next)} className={`${link} hover:bg-raised hover:text-foreground`} aria-label={`Next month, ${formatMonth(next, startDay)}`}>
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
