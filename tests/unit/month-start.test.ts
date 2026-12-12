import { describe, expect, it } from "vitest";
import { addDays, daysBetween, monthOf, monthRange, toMonthDate } from "@/lib/dates";
import { formatMonth, formatMonthShort } from "@/lib/format";

describe("spending months with a start day", () => {
  it("places every date in the month whose range contains it, for every start day", () => {
    for (let startDay = 1; startDay <= 28; startDay++) {
      for (let d = "2027-12-01"; d < "2028-04-01"; d = addDays(d, 1)) {
        const { start, end } = monthRange(monthOf(d, startDay), startDay);
        expect(d >= start && d < end).toBe(true);
        expect(Number(toMonthDate(d, startDay).slice(8))).toBe(daysBetween(start, d) + 1);
      }
    }
  });

  it("labels calendar months by name and others by their dates", () => {
    expect(formatMonth("2026-11", 1)).toBe("November 2026");
    expect(formatMonth("2026-11", 25)).toBe("25 Nov – 24 Dec 2026");
    expect(formatMonth("2026-12", 25)).toBe("25 Dec 2026 – 24 Jan 2027");
    expect(formatMonthShort("2026-11", 1)).toBe("Nov");
    expect(formatMonthShort("2026-12", 25)).toBe("Dec–Jan");
  });
});
