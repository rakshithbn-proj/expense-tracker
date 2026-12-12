import { z } from "zod";
import { istDate, monthOf } from "@/lib/dates";
import { apiRoute, readJson, searchParamsObject } from "@/server/api";
import { db } from "@/server/db/client";
import { budgetReport, setBudget } from "@/server/finance/budgets-service";
import { getMonthStartDay } from "@/server/finance/month-start";

// GET /api/budgets?month=2026-10[&why=Home Expense] -> usage of every budget in force that
// month for that "why" (no `why` = the all-spending budgets)
export const GET = apiRoute(async ({ req, user }) => {
  const { month, why } = z
    .object({ month: z.string().optional(), why: z.string().max(500).optional() })
    .parse(searchParamsObject(req));
  return budgetReport(db(), user.id, month ?? monthOf(istDate(new Date()), await getMonthStartDay(db(), user.id)), why ?? null);
});

const budgetSchema = z.object({
  categoryId: z.string().uuid().nullable(),
  reason: z.string().max(500).nullable().optional(),
  fromMonth: z.string(),
  limitPaise: z.number().int().positive(),
  warnAtPercent: z.number().int().min(1).max(100).optional(),
});

export const PUT = apiRoute(async ({ req, user }) => setBudget(db(), user.id, budgetSchema.parse(await readJson(req))));
