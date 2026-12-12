import Link from "next/link";
import { ZodError } from "zod";
import { ActionForm } from "@/components/action-form";
import { TransactionRow } from "@/components/transaction-row";
import { buttonClass, Card, EmptyState, inputClass, PageHeader, SampleBanner, secondaryButtonClass } from "@/components/ui";
import { CAPTURE_METHODS, PAYMENT_METHODS, TRANSACTION_STATUSES, TRANSACTION_TYPES } from "@/lib/finance-types";
import { CAPTURE_LABELS, formatDayHeading, formatInr, METHOD_LABELS, STATUS_LABELS, TYPE_LABELS } from "@/lib/format";
import { requireUser } from "@/server/auth/dal";
import { db } from "@/server/db/client";
import { lookups } from "@/server/finance/reports-service";
import { listReasons, listTransactions, totalsForFilter, type TransactionDto } from "@/server/finance/transactions-service";
import { CheckboxDropdown } from "@/components/checkbox-dropdown";
import { restoreAction } from "./actions";
import { activeFilterCount, NO_REASON, toFilterParams, toServiceFilter, WHY_SEPARATOR, withParams } from "./filters";

export const metadata = { title: "Transactions · Expenses" };

function Select({ name, label, value, options }: { name: string; label: string; value?: string; options: [string, string][] }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-muted">
      {label}
      <select name={name} defaultValue={value ?? ""} className={inputClass}>
        <option value="">Any</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

function Total({ label, paise, signed = false }: { label: string; paise: number; signed?: boolean }) {
  return (
    <div className="flex flex-col">
      <span className="text-xs text-muted">{label}</span>
      <span className="text-lg font-semibold tabular-nums">
        {signed ? `${paise < 0 ? "−" : "+"}${formatInr(Math.abs(paise))}` : formatInr(paise)}
      </span>
    </div>
  );
}

function Field({ name, label, value, type = "text", placeholder }: { name: string; label: string; value?: string; type?: string; placeholder?: string }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-muted">
      {label}
      <input name={name} type={type} defaultValue={value ?? ""} placeholder={placeholder} className={inputClass} step={type === "number" ? "0.01" : undefined} min={type === "number" ? 0 : undefined} />
    </label>
  );
}

export default async function TransactionsPage({ searchParams }: PageProps<"/transactions">) {
  const user = await requireUser();
  const raw = await searchParams;
  const params = toFilterParams(raw);
  const [names, reasons] = await Promise.all([lookups(db(), user.id), listReasons(db(), user.id)]);

  const active = activeFilterCount(params);
  const showVoided = params.voided === "1";
  const restoreButton = (t: TransactionDto) =>
    t.voidedAt ? (
      <ActionForm action={restoreAction} submitLabel="Restore" pendingLabel="Restoring…" buttonClassName={secondaryButtonClass} className="shrink-0 pr-2">
        <input type="hidden" name="id" value={t.id} />
      </ActionForm>
    ) : undefined;
  let result: Awaited<ReturnType<typeof listTransactions>> | null = null;
  let totals: Awaited<ReturnType<typeof totalsForFilter>> | null = null;
  let error: string | null = null;
  try {
    const filter = toServiceFilter(params);
    [result, totals] = await Promise.all([listTransactions(db(), user.id, filter), active > 0 && !showVoided ? totalsForFilter(db(), user.id, filter) : null]);
  } catch (err) {
    if (!(err instanceof ZodError)) throw err;
    error = "Some filters aren't valid. Check the dates (YYYY-MM-DD) and amounts.";
  }

  const groups = new Map<string, TransactionDto[]>();
  for (const t of result?.items ?? []) groups.set(t.transactionDate, [...(groups.get(t.transactionDate) ?? []), t]);
  const sortedByDate = (params.sort ?? "date-desc").startsWith("date");
  const pages = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;
  const exportQuery = new URLSearchParams(Object.entries(params).filter(([k, v]) => k !== "page" && v) as [string, string][]);
  const exportHref = (format: "csv" | "xlsx") => `/api/export?${new URLSearchParams([["format", format], ...exportQuery])}`;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Transactions">
        <a href={exportHref("csv")} className={secondaryButtonClass} download>
          Export CSV
        </a>
        <a href={exportHref("xlsx")} className={secondaryButtonClass} download>
          Export Excel
        </a>
        <Link href="/transactions/new" className={buttonClass}>
          Add manually
        </Link>
      </PageHeader>

      <details className="rounded-2xl border border-border bg-surface p-4" open={active > 0}>
        <summary className="cursor-pointer text-sm font-semibold">
          Filters{active > 0 ? ` (${active} active)` : ""}
        </summary>
        <form method="get" action="/transactions" className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="col-span-2">
            <Field name="q" label="Search merchant or description" value={params.q} placeholder="e.g. Swiggy" />
          </div>
          <Field name="from" label="From" type="date" value={params.from} />
          <Field name="to" label="To" type="date" value={params.to} />
          <Select
            name="category"
            label="Category"
            value={params.category}
            options={[["uncategorized", "Uncategorized"], ...names.categories.map((c): [string, string] => [c.id, c.name])]}
          />
          <Select name="method" label="Payment method" value={params.method} options={PAYMENT_METHODS.map((m): [string, string] => [m, METHOD_LABELS[m]])} />
          <Field name="app" label="Payment app (when known)" value={params.app} placeholder="e.g. PhonePe" />
          <CheckboxDropdown name="why" label="Why" values={params.why?.split(WHY_SEPARATOR) ?? []} options={[...reasons.map((r): [string, string] => [r, r]), [NO_REASON, "Not given"]]} />
          <CheckboxDropdown name="account" label="Account or card" values={params.account?.split(",") ?? []} options={[...names.accountName.entries()]} />
          <Field name="min" label="Min amount (₹)" type="number" value={params.min} />
          <Field name="max" label="Max amount (₹)" type="number" value={params.max} />
          <Select name="status" label="Status" value={params.status} options={TRANSACTION_STATUSES.map((s): [string, string] => [s, STATUS_LABELS[s]])} />
          <Select name="type" label="Type" value={params.type} options={TRANSACTION_TYPES.map((t): [string, string] => [t, TYPE_LABELS[t]])} />
          <Select name="capture" label="Captured by" value={params.capture} options={CAPTURE_METHODS.map((c): [string, string] => [c, CAPTURE_LABELS[c]])} />
          <Select
            name="sort"
            label="Sort"
            value={params.sort}
            options={[
              ["date-desc", "Newest first"],
              ["date-asc", "Oldest first"],
              ["amount-desc", "Largest first"],
              ["amount-asc", "Smallest first"],
            ]}
          />
          <label className="col-span-2 flex items-center gap-2 text-sm">
            <input type="checkbox" name="review" value="1" defaultChecked={params.review === "1"} className="h-4 w-4" />
            Only transactions that need review
          </label>
          <label className="col-span-2 flex items-center gap-2 text-sm">
            <input type="checkbox" name="voided" value="1" defaultChecked={showVoided} className="h-4 w-4" />
            Show voided transactions
          </label>
          <div className="col-span-2 flex gap-2 md:justify-end">
            <Link href="/transactions" className={secondaryButtonClass}>
              Clear
            </Link>
            <button type="submit" className={buttonClass}>
              Apply filters
            </button>
          </div>
        </form>
      </details>

      {error && (
        <p role="alert" className="rounded-xl border border-danger p-3 text-sm text-danger">
          {error}
        </p>
      )}

      {result && (
        <>
          <SampleBanner count={result.items.filter((t) => t.isSample).length} />
          {totals && (
            <section aria-label="Totals for these filters" className="rounded-2xl border border-border bg-surface px-4 py-3" data-testid="filter-totals">
              <div className="grid grid-cols-3 gap-3">
                <Total label="Out" paise={totals.outPaise} />
                <Total label="In" paise={totals.inPaise} />
                <Total label="Net" paise={totals.netPaise} signed />
              </div>
              <p className="mt-1 text-xs text-muted">All matching transactions, every page. Failed and reversed payments are left out.</p>
            </section>
          )}
          {showVoided && (
            <p className="text-sm text-muted">Only voided transactions are shown. They don&apos;t count in any total until you restore them.</p>
          )}
          <p className="text-sm text-muted" data-testid="result-count">
            {result.total} {showVoided ? "voided " : ""}transaction{result.total === 1 ? "" : "s"}
            {pages > 1 ? ` · page ${result.page} of ${pages}` : ""}
          </p>
          <Card>
            {result.items.length === 0 ? (
              <EmptyState>No transactions match these filters.</EmptyState>
            ) : sortedByDate ? (
              <div className="-mx-2 flex flex-col gap-3">
                {[...groups.entries()].map(([date, txs]) => (
                  <section key={date}>
                    <h2 className="flex justify-between px-2 pb-1 text-xs font-semibold text-muted">
                      <span>{formatDayHeading(date)}</span>
                      {!showVoided && <span className="tabular-nums">
                        {formatInr(txs.filter((t) => t.direction === "debit" && t.transactionStatus !== "failed" && t.transactionStatus !== "reversed").reduce((s, t) => s + t.amountPaise, 0))} out
                      </span>}
                    </h2>
                    <ul>
                      {txs.map((t) => (
                        <TransactionRow key={t.id} t={t} categoryName={names.categoryName} accountName={names.accountName} showDate={false} action={restoreButton(t)} />
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            ) : (
              <ul className="-mx-2">
                {result.items.map((t) => (
                  <TransactionRow key={t.id} t={t} categoryName={names.categoryName} accountName={names.accountName} action={restoreButton(t)} />
                ))}
              </ul>
            )}
          </Card>
          {pages > 1 && (
            <nav aria-label="Pages" className="flex justify-between">
              {result.page > 1 ? (
                <Link className={secondaryButtonClass} href={withParams(params, { page: String(result.page - 1) })}>
                  ‹ Previous
                </Link>
              ) : (
                <span />
              )}
              {result.page < pages && (
                <Link className={secondaryButtonClass} href={withParams(params, { page: String(result.page + 1) })}>
                  Next ›
                </Link>
              )}
            </nav>
          )}
        </>
      )}
    </div>
  );
}
