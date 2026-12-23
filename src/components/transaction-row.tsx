import Link from "next/link";
import { Fragment, type ReactNode } from "react";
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
  const tags = [
    t.transactionStatus !== "posted" && <Badge tone={t.transactionStatus === "pending" ? "info" : "neutral"}>{STATUS_LABELS[t.transactionStatus]}</Badge>,
    t.voidedAt && <Badge tone="danger">Voided</Badge>,
    t.needsReview && <Badge tone="attention">Needs review</Badge>,
    t.originalAmountPaise !== null && <Badge tone="info">Edited, was {formatInr(t.originalAmountPaise)}</Badge>,
  ].filter(Boolean);
  const facts = [t.isSample && "Sample", showType ? TYPE_LABELS[t.transactionType] : (category ?? "Uncategorized"), t.reason, t.financialAccountId && accountName.get(t.financialAccountId)].filter(Boolean);
  const struck = t.transactionStatus === "failed" || t.transactionStatus === "reversed" || t.voidedAt;
  return (
    <li className={`border-t border-border first:border-t-0 ${action ? "flex items-center gap-2" : ""}`}>
      <Link
        href={`/transactions/${t.id}`}
        className="flex min-h-16 min-w-0 flex-1 items-center gap-4 rounded-lg px-2 py-2 transition-colors hover:bg-raised"
        data-testid="transaction-row"
      >
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm">{title}</div>
          <div className="mt-1 truncate text-xs text-muted">
            {showDate && <span className="sm:hidden">{formatDayShort(t.transactionDate)} · </span>}
            {facts.join(" · ")}
          </div>
          {tags.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-x-3">
              {tags.map((tag, i) => (
                <Fragment key={i}>{tag}</Fragment>
              ))}
            </div>
          )}
        </div>
        {showDate && <span className="hidden w-14 shrink-0 text-xs text-muted sm:block">{formatDayShort(t.transactionDate)}</span>}
        <div className={`shrink-0 text-right text-sm tabular-nums sm:min-w-24 ${struck ? "text-muted line-through" : t.direction === "credit" ? "text-success" : ""}`}>
          {formatSignedInr(t.amountPaise, t.direction)}
        </div>
      </Link>
      {action}
    </li>
  );
}
