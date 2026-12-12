import "server-only";
import { eq } from "drizzle-orm";
import { MAX_MONTH_START_DAY } from "@/lib/dates";
import { recordAudit } from "@/server/audit";
import { users } from "@/server/db/schema";
import { DomainError } from "@/server/errors";
import type { Executor } from "./db-types";

// The day on which the user's spending months start (1 = calendar months).
export async function getMonthStartDay(db: Executor, userId: string): Promise<number> {
  const [row] = await db.select({ day: users.monthStartDay }).from(users).where(eq(users.id, userId));
  return row?.day ?? 1;
}

// Totals are always worked out from the transactions, so this re-divides past months too.
export async function setMonthStartDay(db: Executor, userId: string, day: number) {
  if (!Number.isInteger(day) || day < 1 || day > MAX_MONTH_START_DAY) {
    throw new DomainError("invalid_month_start", `Choose a day from 1 to ${MAX_MONTH_START_DAY}.`);
  }
  await db.update(users).set({ monthStartDay: day, updatedAt: new Date() }).where(eq(users.id, userId));
  await recordAudit(db, { userId, entityType: "user", entityId: userId, action: "set_month_start_day", metadata: { day } });
}
