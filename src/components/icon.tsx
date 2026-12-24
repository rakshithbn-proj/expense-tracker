// The app's one icon set: 24px grid, 1.5 stroke, coloured by the surrounding text.
const PATHS = {
  overview: "M3 11l9-7 9 7v9H3z",
  transactions: "M4 7h16M4 12h16M4 17h10",
  reports: "M5 20v-9M12 20V4M19 20v-6",
  automation: "M4 12a8 8 0 0114-5.3M20 12a8 8 0 01-14 5.3M18 3v4h-4M6 21v-4h4",
  alerts: "M6 16v-5a6 6 0 0112 0v5l2 2H4zM10 21h4",
  budgets: "M12 3a9 9 0 109 9h-9z",
  settings: "M4 8h10M18 8h2M4 16h2M10 16h10M16 6v4M8 14v4",
  left: "M14.5 6l-6 6 6 6",
  right: "M9.5 6l6 6-6 6",
  down: "M6 9.5l6 6 6-6",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "h-[18px] w-[18px]" }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}
