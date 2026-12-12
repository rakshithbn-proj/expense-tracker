import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createAccount } from "@/server/finance/accounts-service";
import { budgetReport, listBudgets, setBudget } from "@/server/finance/budgets-service";
import { dailyAllowance } from "@/server/finance/daily-allowance-service";
import { getMonthStartDay, setMonthStartDay } from "@/server/finance/month-start";
import { overview, reports } from "@/server/finance/reports-service";
import { createTransaction, summarizeMonth } from "@/server/finance/transactions-service";
import { createOwner } from "@/server/users";
import { closeTestDb, resetDb, testDb } from "../support/db";

let userId: string;
let bank: string;

const spend = (transactionDate: string, rupees: number) =>
  createTransaction(
    testDb(),
    userId,
    { transactionDate, amountPaise: rupees * 100, direction: "debit", transactionType: "purchase", financialAccountId: bank },
    { captureMethod: "manual" },
  );

beforeEach(async () => {
  await resetDb();
  userId = (await createOwner(testDb(), "owner@example.com", "a-long-test-password")).id;
  bank = (await createAccount(testDb(), userId, { institutionName: "HDFC Bank", accountName: "Savings", accountType: "bank_account" })).id;
});
afterAll(closeTestDb);

describe("month start day", () => {
  it("defaults to the 1st and accepts 1 to 28 only", async () => {
    expect(await getMonthStartDay(testDb(), userId)).toBe(1);
    for (const bad of [0, 29, 2.5, NaN]) await expect(setMonthStartDay(testDb(), userId, bad)).rejects.toThrow("from 1 to 28");
    await setMonthStartDay(testDb(), userId, 28);
    expect(await getMonthStartDay(testDb(), userId)).toBe(28);
  });

  it("moves net spending to the chosen month on every page", async () => {
    await setMonthStartDay(testDb(), userId, 25);
    await spend("2026-10-24", 1); // two months back
    await spend("2026-10-25", 10); // first day of the previous month
    await spend("2026-11-24", 20); // its last day
    await spend("2026-11-25", 300); // first day of the current month
    await spend("2026-12-12", 400);

    expect((await summarizeMonth(testDb(), userId, "2026-11")).netSpendPaise).toBe(700_00);
    const view = await overview(testDb(), userId, "2026-11", "2026-12-12");
    expect(view).toMatchObject({ isCurrent: true, throughDay: 18 });
    expect(view.summary.netSpendPaise).toBe(700_00);
    expect(view.previous.netSpendPaise).toBe(30_00);
    expect(view.previousSameDaysPaise).toBe(10_00);
    expect(view.cumulative.current).toHaveLength(18);
    expect(view.cumulative.current[0]).toBe(300_00);
    expect(view.cumulative.current[17]).toBe(700_00);
    expect(view.weekdays.reduce((s, w) => s + w.days, 0)).toBe(18);

    const r = await reports(testDb(), userId, { from: "2026-11-25", to: "2026-12-12" }, "2026-12-12");
    expect(r.monthly.slice(-3).map((m) => [m.month, m.netSpendPaise])).toEqual([["2026-09", 1_00], ["2026-10", 30_00], ["2026-11", 700_00]]);
  });

  it("keeps the limit in force when the start day changes, and lets it be replaced", async () => {
    await setBudget(testDb(), userId, { categoryId: null, fromMonth: "2026-12", limitPaise: 1000_00 });
    await setMonthStartDay(testDb(), userId, 25);
    // Set for December; the current month is now 25 Nov to 24 Dec.
    expect((await budgetReport(testDb(), userId, "2026-11")).overall?.limitPaise).toBe(1000_00);
    expect((await budgetReport(testDb(), userId, "2026-10")).overall).toBeNull();

    await setBudget(testDb(), userId, { categoryId: null, fromMonth: "2026-11", limitPaise: 2000_00 });
    expect((await budgetReport(testDb(), userId, "2026-11")).overall?.limitPaise).toBe(2000_00);
    expect((await listBudgets(testDb(), userId)).map((b) => b.periodStart)).toEqual(["2026-11-25"]);

    await setMonthStartDay(testDb(), userId, 1);
    expect((await budgetReport(testDb(), userId, "2026-12")).overall?.limitPaise).toBe(2000_00);
  });

  it("hands out the daily allowance over the chosen month", async () => {
    await setMonthStartDay(testDb(), userId, 25);
    await setBudget(testDb(), userId, { categoryId: null, fromMonth: "2026-11", limitPaise: 30_000_00 });
    await spend("2026-11-24", 9_999); // the month before: not counted
    await spend("2026-11-25", 800);

    // Second day of a 30-day month: ₹1,000 a day plus ₹200 carried over.
    const second = (await dailyAllowance(testDb(), userId, "2026-11-26"))!;
    expect(second).toMatchObject({ startMonth: "2026-11", startDay: 25 });
    expect(second.today).toMatchObject({ date: "2026-11-26", availableTodayPaise: 1_200_00, daysAfterToday: 28 });
    // It runs across 1 December and ends on the 24th.
    expect((await dailyAllowance(testDb(), userId, "2026-12-24"))!.today.daysAfterToday).toBe(0);
    expect((await dailyAllowance(testDb(), userId, "2026-12-25"))!.today).toMatchObject({ daysInMonth: 31, carryInPaise: 29_200_00 });
  });
});
