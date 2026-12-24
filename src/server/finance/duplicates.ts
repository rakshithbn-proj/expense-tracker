import "server-only";
import { and, eq, gte, isNull, lte, sql, type SQL } from "drizzle-orm";
import { addDays } from "@/lib/dates";
import type { Direction } from "@/lib/finance-types";
import { transactions } from "@/server/db/schema";
import type { Executor } from "./db-types";

export const POSSIBLE_DUPLICATE = "possible duplicate of a transaction already recorded";

// The amount the bank reported: the user's own edit (say, to their share of a split) mustn't
// stop a second alert for the same payment from matching.
export const reportedAmount = sql<string>`coalesce(${transactions.originalAmount}, ${transactions.amount})`;

// Is a payment that looks like this one already on the account? `among` narrows which count.
export async function hasSimilar(
  db: Executor,
  payment: { userId: string; accountId: string; amount: string; direction: Direction; date: string },
  among: SQL,
): Promise<boolean> {
  const [similar] = await db
    .select({ id: transactions.id })
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, payment.userId),
        eq(transactions.financialAccountId, payment.accountId),
        eq(reportedAmount, payment.amount),
        eq(transactions.direction, payment.direction),
        isNull(transactions.voidedAt),
        gte(transactions.transactionDate, addDays(payment.date, -1)),
        lte(transactions.transactionDate, addDays(payment.date, 1)),
        among,
      ),
    )
    .limit(1);
  return !!similar;
}
