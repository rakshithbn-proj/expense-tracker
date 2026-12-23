import Link from "next/link";
import type { ReactNode } from "react";
import { Figure, type FigureName } from "./figure";

export function Card({ title, action, children, className = "" }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-2xl border border-border bg-surface p-4 md:p-6 ${className}`}>
      {(title || action) && (
        <div className="mb-4 flex items-baseline justify-between gap-3">
          {title && <h2 className="text-base font-medium">{title}</h2>}
          {action && <div className="text-sm">{action}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-medium">{title}</h1>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

// One figure in a strip. Text stays in ink colours; colour never carries the meaning alone.
export function StatTile({ label, value, detail }: { label: string; value: string; detail?: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="truncate text-sm text-muted">{label}</div>
      <div className="mt-1 text-2xl font-medium tabular-nums">{value}</div>
      {detail && <div className="mt-1 text-xs text-muted">{detail}</div>}
    </div>
  );
}

const badgeTones = {
  neutral: "",
  attention: "bg-warning",
  danger: "bg-critical",
  info: "bg-brand",
} as const;

// Quiet status text. A dot marks the ones that need noticing; the words carry the meaning.
export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: keyof typeof badgeTones }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs whitespace-nowrap ${tone === "neutral" ? "text-muted" : "text-foreground"}`}>
      {tone !== "neutral" && <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${badgeTones[tone]}`} aria-hidden />}
      {children}
    </span>
  );
}

// A `figure` suits a card with nothing else in it; leave it out for a line inside a fuller card.
export function EmptyState({ children, figure }: { children: ReactNode; figure?: FigureName }) {
  const text = <p className="text-sm leading-relaxed text-muted">{children}</p>;
  if (!figure) return text;
  return (
    <div className="flex flex-col gap-3">
      <div className="w-44">
        <Figure name={figure} />
      </div>
      {text}
    </div>
  );
}

// Shown whenever a view includes seeded sample data, so it's never mistaken for real spending.
export function SampleBanner({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <div role="note" className="rounded-xl border border-border bg-surface px-4 py-3 text-sm text-muted">
      <strong className="text-foreground">Sample data:</strong> {count} transaction{count === 1 ? "" : "s"} shown here {count === 1 ? "is" : "are"} synthetic
      development data, not real spending. Remove with <code>npm run db:seed:sample -- --remove</code>.
    </div>
  );
}

// Every figure states which transactions it includes. Long ones fold behind a `summary`.
export function Definition({ children, summary }: { children: ReactNode; summary?: string }) {
  if (summary) {
    return (
      <details className="mt-4 text-xs text-muted">
        <summary className="cursor-pointer">{summary}</summary>
        <p className="mt-2 max-w-prose leading-relaxed">{children}</p>
      </details>
    );
  }
  return <p className="mt-4 max-w-prose text-xs leading-relaxed text-muted">{children}</p>;
}

export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="font-medium text-brand underline-offset-2 hover:underline">
      {children}
    </Link>
  );
}

export const inputClass =
  "h-10 w-full rounded-[10px] border border-border bg-surface px-3 text-base text-foreground outline-none transition-colors focus:border-brand md:text-sm";
export const buttonClass =
  "inline-flex h-10 items-center justify-center rounded-[10px] bg-button px-4 text-sm font-medium text-button-contrast transition-[opacity,transform] hover:opacity-90 active:scale-[0.98] disabled:opacity-60";
export const secondaryButtonClass =
  "inline-flex h-10 items-center justify-center rounded-[10px] border border-border bg-surface px-4 text-sm font-medium transition-[background-color,transform] hover:bg-raised active:scale-[0.98] disabled:opacity-60";
