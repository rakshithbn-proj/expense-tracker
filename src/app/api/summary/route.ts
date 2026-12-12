import { z } from "zod";
import { istDate, isValidMonth, monthOf } from "@/lib/dates";
import { apiRoute, searchParamsObject } from "@/server/api";
import { db } from "@/server/db/client";
import { getMonthStartDay } from "@/server/finance/month-start";
import { summarizeMonth } from "@/server/finance/transactions-service";

// GET /api/summary?month=2026-10 (a month is named after the calendar month it starts in)
export const GET = apiRoute(async ({ req, user }) => {
  const { month: requested } = z
    .object({ month: z.string().refine(isValidMonth, "Use YYYY-MM").optional() })
    .parse(searchParamsObject(req));
  const month = requested ?? monthOf(istDate(new Date()), await getMonthStartDay(db(), user.id));
  return { month, ...(await summarizeMonth(db(), user.id, month)) };
});
