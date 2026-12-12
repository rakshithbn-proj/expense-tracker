import Link from "next/link";
import type { ReactNode } from "react";
import { formatDayShort, formatInr, formatSignedInr, STATUS_LABELS, TYPE_LABELS } from "@/lib/format";
import type { TransactionDto } from "@/server/finance/transactions-service";
import { Badge } from "./ui";

export function TransactionRow({
  t,
  categoryName,
  accountName,
  showDate = true,
  action,
}: {
  t: TransactionDto;
  categoryName: Map<string, string>;
  accountName: Map<string, string>;
  showDate?: boolean;
  action?: ReactNode; // a button shown next to the row
}) {
  const title = t.merchantName ?? t.originalDescription ?? TYPE_LABELS[t.transactionType];
  const category = t.categoryId ? categoryName.get(t.categoryId) : null;
  // Refunds show the category they reduce; a linked reversal just cancels its original.
  const showType = !["purchase", "fee", "refund"].includes(t.transactionType);
  return (
    <li className={action ? "flex items-center gap-2" : undefined}>
      <Link
        href={`/transactions/${t.id}`}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-background"
        data-testid="transaction-row"
      >
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{title}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
            {showDate && <span>{formatDayShort(t.transactionDate)}</span>}
            <span>{showType ? TYPE_LABELS[t.transactionType] : (category ?? "Uncategorized")}</span>
            {t.financialAccountId && <span className="truncate">{accountName.get(t.financialAccountId)}</span>}
            {t.reason && <span className="truncate">{t.reason}</span>}
            {t.transactionStatus !== "posted" && (
              <Badge tone={t.transactionStatus === "pending" ? "info" : "neutral"}>{STATUS_LABELS[t.transactionStatus]}</Badge>
            )}
            {t.voidedAt && <Badge tone="danger">Voided</Badge>}
            {t.needsReview && <Badge tone="attention">Needs review</Badge>}
            {t.isSample && <Badge>Sample</Badge>}
            {t.originalAmountPaise !== null && <Badge tone="info">Edited · was {formatInr(t.originalAmountPaise)}</Badge>}
          </div>
        </div>
        <div
          className={`shrink-0 text-sm font-semibold tabular-nums ${t.transactionStatus === "failed" || t.transactionStatus === "reversed" || t.voidedAt ? "text-muted line-through" : t.direction === "credit" ? "text-success" : ""}`}
        >
          {formatSignedInr(t.amountPaise, t.direction)}
        </div>
      </Link>
      {action}
    </li>
  );
}
