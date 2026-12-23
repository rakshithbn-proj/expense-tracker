import { formatInr } from "@/lib/format";

type State = "ok" | "warning" | "exceeded";

const STATE = {
  ok: { label: "On track", color: "var(--bar)" },
  warning: { label: "Near limit", color: "var(--status-warning)" },
  exceeded: { label: "Over budget", color: "var(--status-critical)" },
} as const;

// The fill turns amber or red only when it matters; the state is always spelled out too.
export function BudgetMeter({
  label,
  spentPaise,
  limitPaise,
  percentUsed,
  state,
}: {
  label: string;
  spentPaise: number;
  limitPaise: number;
  percentUsed: number;
  state: State;
}) {
  const s = STATE[state];
  const remaining = limitPaise - Math.max(0, spentPaise);
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
        <span className="min-w-0 truncate">{label}</span>
        <span className="ml-auto tabular-nums">
          {formatInr(Math.max(0, spentPaise))} <span className="text-muted">of {formatInr(limitPaise)}</span>
        </span>
      </div>
      <div
        className="h-1 w-full overflow-hidden rounded-full bg-track"
        role="meter"
        aria-label={`${label} budget used`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(percentUsed, 100)}
        aria-valuetext={`${percentUsed}% used, ${s.label}`}
      >
        <div className="h-full rounded-full" style={{ width: `${Math.min(percentUsed, 100)}%`, background: s.color }} />
      </div>
      <div className="mt-2 flex flex-wrap justify-between gap-x-3 text-xs text-muted">
        <span>
          {s.label} · {percentUsed}% used
        </span>
        <span className="ml-auto tabular-nums">{remaining >= 0 ? `${formatInr(remaining)} left` : `${formatInr(-remaining)} over`}</span>
      </div>
    </div>
  );
}
