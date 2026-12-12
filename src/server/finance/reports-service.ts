import "server-only";
import { and, asc, desc, eq, gte, inArray, isNull, lt, min, or, sql, type SQL } from "drizzle-orm";
import { addDays, addMonths, istDate, monthOf, monthRange, toMonthDate } from "@/lib/dates";
import { decimalToPaise } from "@/lib/money";
import { categories, financialAccounts, transactions } from "@/server/db/schema";
import { spendingEffect, summarize, type LedgerTransaction, type ParentInfo } from "./accounting";
import {
  cumulativeByDay,
  daysInMonth,
  detectRecurring,
  groupSpending,
  suggestBudgets,
  unusualSpending,
  weekdayPattern,
  type AnalyzedTx,
} from "./analytics";
import { budgetReport } from "./budgets-service";
import type { Executor } from "./db-types";
import { getMonthStartDay } from "./month-start";
import { effectiveReason, toDto } from "./transactions-service";

type Range = { start: string; endExclusive: string };

export type Analyzed = { items: AnalyzedTx[]; parents: Map<string, ParentInfo> };

// Loads every non-voided transaction in the range with its spending effect attached.
// `parents` holds the category of every refunded/reversed original, wherever its date falls.
export async function loadAnalyzed(db: Executor, userId: string, range: Range): Promise<Analyzed> {
  const startDay = await getMonthStartDay(db, userId);
  const rows = await db
    .select()
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, userId),
        isNull(transactions.voidedAt),
        gte(transactions.transactionDate, range.start),
        lt(transactions.transactionDate, range.endExclusive),
      ),
    );

  const parentIds = [...new Set(rows.map((r) => r.parentTransactionId).filter((p): p is string => !!p))];
  const parents = new Map<string, ParentInfo>();
  const parentReasons = new Map<string, string | null>();
  if (parentIds.length) {
    const ps = await db
      .select({ id: transactions.id, categoryId: transactions.categoryId, reason: transactions.reason })
      .from(transactions)
      .where(and(eq(transactions.userId, userId), inArray(transactions.id, parentIds)));
    for (const p of ps) {
      parents.set(p.id, { categoryId: p.categoryId });
      parentReasons.set(p.id, p.reason);
    }
  }

  const items = rows.map((r): AnalyzedTx => {
    const ledger: LedgerTransaction = {
      id: r.id,
      amountPaise: decimalToPaise(r.amount),
      currency: r.currency,
      direction: r.direction,
      type: r.transactionType,
      status: r.transactionStatus,
      categoryId: r.categoryId,
      parentTransactionId: r.parentTransactionId,
      voided: false,
    };
    const effect =
      r.currency === "INR" ? spendingEffect(ledger, r.parentTransactionId ? parents.get(r.parentTransactionId) : undefined) : null;
    return {
      id: r.id,
      date: r.transactionDate,
      monthDate: toMonthDate(r.transactionDate, startDay),
      merchant: r.merchantName ?? r.originalDescription,
      merchantKey: r.merchantNormalized,
      accountId: r.financialAccountId,
      paymentMethod: r.paymentMethod,
      paymentApp: r.paymentApp,
      type: r.transactionType,
      direction: r.direction,
      status: r.transactionStatus,
      amountPaise: ledger.amountPaise,
      currency: r.currency,
      effectPaise: effect?.amountPaise ?? 0,
      effectCategoryId: effect?.categoryId ?? null,
      captureMethod: r.captureMethod,
      isSample: r.isSample,
      reason: (r.parentTransactionId ? parentReasons.get(r.parentTransactionId) : null) || r.reason || null,
      ledger,
    };
  });
  return { items, parents };
}

// One summary per month from already-loaded rows, using the shared accounting.
export function summarizeMonths({ items, parents }: Analyzed, months: string[]) {
  return months.map((month) => ({
    month,
    ...summarize(items.filter((t) => t.monthDate.startsWith(month)).map((t) => t.ledger), parents),
  }));
}

export async function earliestTransactionDate(db: Executor, userId: string): Promise<string | null> {
  const [row] = await db
    .select({ first: min(transactions.transactionDate) })
    .from(transactions)
    .where(and(eq(transactions.userId, userId), isNull(transactions.voidedAt)));
  return row?.first ?? null;
}

export async function lookups(db: Executor, userId: string) {
  const [cats, accounts] = await Promise.all([
    db.select().from(categories).where(eq(categories.userId, userId)).orderBy(asc(categories.name)),
    db
      .select()
      .from(financialAccounts)
      .where(eq(financialAccounts.userId, userId))
      .orderBy(asc(financialAccounts.institutionName), asc(financialAccounts.accountName)),
  ]);
  return {
    categories: cats,
    accounts,
    categoryName: new Map(cats.map((c) => [c.id, c.name])),
    accountName: new Map(accounts.map((a) => [a.id, `${a.institutionName} ${a.accountName}${a.maskedIdentifier ? ` ••${a.maskedIdentifier}` : ""}`])),
  };
}

// Everything the overview page shows for one month. `reason` narrows the whole page to the
// payments explained with that "why" (null means everything), budgets included: each "why"
// has its own limits.
export async function overview(db: Executor, userId: string, month: string, today = istDate(new Date()), reason: string | null = null) {
  const startDay = await getMonthStartDay(db, userId);
  const { start, end } = monthRange(month, startDay);
  const historyStart = monthRange(addMonths(month, -3), startDay).start;
  const isCurrent = monthOf(today, startDay) === month;
  const throughDay = isCurrent ? dayOfMonth(today, startDay) : daysInMonth(month);
  const previousMonth = addMonths(month, -1);
  const mine = (...extra: SQL[]) =>
    and(eq(transactions.userId, userId), isNull(transactions.voidedAt), ...(reason === null ? [] : [sql`${effectiveReason} = ${reason}`]), ...extra);
  const inMonth = [gte(transactions.transactionDate, start), lt(transactions.transactionDate, end)];

  const [loaded, earliest, budgets, recentRows, reviewRows, refundsAndReversals] = await Promise.all([
    loadAnalyzed(db, userId, { start: historyStart, endExclusive: end }),
    earliestTransactionDate(db, userId),
    budgetReport(db, userId, month, reason),
    db
      .select()
      .from(transactions)
      .where(mine(...inMonth))
      .orderBy(desc(transactions.transactionDate), desc(transactions.createdAt))
      .limit(8),
    db.select({ id: transactions.id }).from(transactions).where(mine(eq(transactions.needsReview, true))),
    db
      .select()
      .from(transactions)
      .where(mine(...inMonth, or(eq(transactions.transactionType, "refund"), eq(transactions.transactionType, "reversal"))!))
      .orderBy(desc(transactions.transactionDate))
      .limit(5),
  ]);

  const history = reason === null ? loaded : { items: loaded.items.filter((t) => t.reason === reason), parents: loaded.parents };
  const current = history.items.filter((t) => t.date >= start && t.date < end);
  const [thisSummary, prevSummary] = summarizeMonths(history, [month, previousMonth]);

  return {
    month,
    reason,
    isCurrent,
    throughDay,
    summary: thisSummary,
    previous: prevSummary,
    // Same days of the previous month, so a part-month is compared fairly.
    previousSameDaysPaise: cumulativeByDay(history.items, previousMonth)[Math.min(throughDay, daysInMonth(previousMonth)) - 1] ?? 0,
    cumulative: {
      current: cumulativeByDay(current, month).slice(0, throughDay),
      previous: cumulativeByDay(history.items, previousMonth),
    },
    byCategory: groupSpending(current, (t) => t.effectCategoryId, "uncategorized"),
    topMerchants: groupSpending(current, (t) => t.merchantKey, "Unknown merchant").slice(0, 5),
    merchantDisplay: new Map(current.filter((t) => t.merchantKey).map((t) => [t.merchantKey!, t.merchant ?? t.merchantKey!])),
    byPaymentMethod: groupSpending(current, (t) => t.paymentMethod),
    weekdays: weekdayPattern(current, start, isCurrent ? today : addDays(end, -1)),
    recent: recentRows.map(toDto),
    refundsAndReversals: refundsAndReversals.map(toDto),
    needsReviewCount: reviewRows.length,
    sampleCount: current.filter((t) => t.isSample).length,
    captureMethods: countBy(current, (t) => t.captureMethod),
    budgets,
    insights: unusualSpending(history.items, month, throughDay, earliest, startDay),
  };
}

// Which day of its spending month a date is (1 = the month's first day).
const dayOfMonth = (date: string, startDay: number) => Number(toMonthDate(date, startDay).slice(8, 10));

function countBy<T>(items: T[], keyOf: (t: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of items) out[keyOf(t)] = (out[keyOf(t)] ?? 0) + 1;
  return out;
}

// Suggested limits from the three complete months before `month`, for one "why" (null = all
// spending). Never saved automatically.
export async function budgetSuggestions(db: Executor, userId: string, month: string, reason: string | null = null) {
  const startDay = await getMonthStartDay(db, userId);
  const [history, earliest] = await Promise.all([
    loadAnalyzed(db, userId, { start: monthRange(addMonths(month, -3), startDay).start, endExclusive: monthRange(month, startDay).start }),
    earliestTransactionDate(db, userId),
  ]);
  const items = reason === null ? history.items : history.items.filter((t) => t.reason === reason);
  return suggestBudgets(items, month, earliest, startDay);
}

// Data for the reports page over an arbitrary date range, plus six months of history.
export async function reports(db: Executor, userId: string, range: { from: string; to: string }, today = istDate(new Date())) {
  const toExclusive = new Date(Date.parse(`${range.to}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const startDay = await getMonthStartDay(db, userId);
  const lastMonth = monthOf(range.to, startDay);
  const months = Array.from({ length: 6 }, (_, i) => addMonths(lastMonth, i - 5));
  const historyStart = monthRange(months[0], startDay).start;

  const [inRange, history, earliest] = await Promise.all([
    loadAnalyzed(db, userId, { start: range.from, endExclusive: toExclusive }),
    loadAnalyzed(db, userId, { start: historyStart < range.from ? historyStart : range.from, endExclusive: monthRange(lastMonth, startDay).end }),
    earliestTransactionDate(db, userId),
  ]);
  const isCurrent = monthOf(today, startDay) === lastMonth;

  return {
    range,
    items: inRange.items,
    monthly: summarizeMonths(history, months),
    recurring: detectRecurring(history.items.filter((t) => t.date >= historyStart), months.length),
    insights: unusualSpending(history.items, lastMonth, isCurrent ? dayOfMonth(today, startDay) : daysInMonth(lastMonth), earliest, startDay),
    budgetSuggestions: suggestBudgets(history.items, lastMonth, earliest, startDay),
    earliest,
  };
}
