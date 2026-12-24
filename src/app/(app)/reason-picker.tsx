"use client";

import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { ALL_REASONS } from "./why";

// Chooses which "why" a page (Overview or Budgets) shows; keeps the month in view.
export function ReasonPicker({
  label = "Why",
  month,
  value,
  reasons,
  basePath = "/",
}: {
  label?: string;
  month?: string;
  value: string;
  reasons: string[];
  basePath?: string;
}) {
  const router = useRouter();
  return (
    <label className="flex min-w-0 items-center gap-2 text-sm text-muted">
      <span className="shrink-0">{label}</span>
      <span className="relative flex min-w-0 items-center text-foreground">
        {/* 16px on phones: iOS zooms the page when a smaller field gets focus. */}
        <select
          name="why"
          aria-label="Why"
          value={value}
          className="field-sizing-content h-10 max-w-60 min-w-0 cursor-pointer appearance-none truncate rounded-lg bg-transparent pr-6 text-base md:text-sm"
          onChange={(e) => router.push(`${basePath}?${new URLSearchParams({ ...(month ? { month } : {}), why: e.target.value })}`)}
          data-testid="net-spending-why"
        >
          <option value={ALL_REASONS}>All spending</option>
          {reasons.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        <Icon name="down" className="pointer-events-none absolute right-0 h-4 w-4 text-muted" />
      </span>
    </label>
  );
}
