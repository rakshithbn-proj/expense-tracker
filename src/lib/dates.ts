// Calendar dates are "YYYY-MM-DD" strings in India time (Asia/Kolkata, UTC+05:30, no DST).
// Months are "YYYY-MM".

export const APP_TIME_ZONE = "Asia/Kolkata";

const dateFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function istDate(instant: Date): string {
  return dateFmt.format(instant);
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;

export function isValidDate(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === value;
}

export function isValidMonth(value: string): boolean {
  const m = MONTH_RE.exec(value);
  return !!m && Number(m[2]) >= 1 && Number(m[2]) <= 12;
}

// Spending months. The user chooses the day a month starts on (1–28, so that every calendar month
// has it). A month is named after the calendar month it starts in: with start day 25, "2026-11"
// is 25 Nov to 24 Dec. It therefore always has as many days as that calendar month.
export const MAX_MONTH_START_DAY = 28;

// Half-open range [start, end) of calendar dates for a month.
export function monthRange(month: string, startDay = 1): { start: string; end: string } {
  if (!isValidMonth(month)) throw new Error(`Invalid month: ${month}`);
  const dd = String(startDay).padStart(2, "0");
  return { start: `${month}-${dd}`, end: `${addMonths(month, 1)}-${dd}` };
}

// A date's position in its spending month, written as "<month>-<day of that month>": with start
// day 25, 25 Nov is "2026-11-01" and 24 Dec is "2026-11-30".
export function toMonthDate(date: string, startDay: number): string {
  return addDays(date, 1 - startDay);
}

// The spending month a calendar date falls in.
export function monthOf(date: string, startDay: number): string {
  return toMonthDate(date, startDay).slice(0, 7);
}

export function addMonths(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const total = y * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

export function addDays(date: string, delta: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}
