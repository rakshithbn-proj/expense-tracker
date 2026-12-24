import "server-only";
import { and, eq, isNull, ne } from "drizzle-orm";
import type { AccountType, CaptureMethod } from "@/lib/finance-types";
import { paiseToDecimal } from "@/lib/money";
import type { Database } from "@/server/db/client";
import { financialAccounts, transactions, users } from "@/server/db/schema";
import { createAccount } from "@/server/finance/accounts-service";
import type { Executor } from "@/server/finance/db-types";
import { hasSimilar, POSSIBLE_DUPLICATE, reportedAmount } from "@/server/finance/duplicates";
import { createTransaction } from "@/server/finance/transactions-service";
import { nameKey, ownAccountNames } from "@/server/env";
import type { ParsedAlert } from "./email/types";

// What any capture source has established about one payment. Source-agnostic: the Gmail adapter
// produces it from an alert email, and later adapters (iPhone Shortcut, statements) do the same.
export type CapturedEvent = Omit<ParsedAlert, "parserId"> & { paymentApp?: string | null };

export type IngestResult = { transactionId: string; matchStatus: "created" | "matched_existing" | "possible_duplicate" };

const normalizeInstitution = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

// Finds the user's account that the alert refers to, or creates it from what the alert states
// (institution, card or account type, last digits). Never guesses between several candidates.
export async function resolveAccount(
  db: Executor,
  userId: string,
  e: Pick<CapturedEvent, "institutionKey" | "institutionName" | "accountType" | "accountLast">,
): Promise<{ id: string; created: boolean } | null> {
  if (!e.accountLast) return null;
  const accounts = await db
    .select()
    .from(financialAccounts)
    .where(and(eq(financialAccounts.userId, userId), eq(financialAccounts.accountType, e.accountType as AccountType)));
  const sameDigits = accounts.filter((a) => a.maskedIdentifier && (a.maskedIdentifier.endsWith(e.accountLast!) || e.accountLast!.endsWith(a.maskedIdentifier)));
  const sameBank = sameDigits.filter((a) => normalizeInstitution(a.institutionName).includes(e.institutionKey));
  if (sameBank.length === 1) return { id: sameBank[0].id, created: false };
  if (sameBank.length === 0 && sameDigits.length === 1) return { id: sameDigits[0].id, created: false };
  if (sameBank.length > 1 || sameDigits.length > 1) return null; // ambiguous: leave the account unknown for review

  const digits = /^\d{2,6}$/.test(e.accountLast) ? e.accountLast : null;
  const account = await createAccount(db, userId, {
    institutionName: e.institutionName,
    accountName: e.accountType === "credit_card" ? "Credit Card" : "Account",
    accountType: e.accountType,
    maskedIdentifier: digits,
  });
  return { id: account.id, created: true };
}

// Money sent to, or received from, the user's own name is an own-account transfer, not spending
// or income. createTransaction() then pairs it with the other account's side, or flags it.
export function asOwnTransfer<E extends Pick<CapturedEvent, "merchant" | "transactionType">>(e: E, ownNames: string[]): E {
  if (!e.merchant || (e.transactionType !== "purchase" && e.transactionType !== "income")) return e;
  return ownNames.includes(nameKey(e.merchant)) ? { ...e, transactionType: "internal_transfer" } : e;
}

// OWN_ACCOUNT_NAMES names the reviewer's own accounts, so it never applies to a reviewed login.
export async function ownNamesFor(db: Executor, userId: string): Promise<string[]> {
  const [user] = await db.select({ reviewerId: users.reviewerId }).from(users).where(eq(users.id, userId));
  return user?.reviewerId ? [] : ownAccountNames();
}

type IngestOptions = { captureMethod: CaptureMethod; deduplicationKey: string };

// One event at a time per login, so copies arriving together can't both miss each other and record
// the payment, or a new account, twice. Taken before any other lock, so it can't deadlock.
export async function ingestEvent(db: Database, userId: string, e: CapturedEvent, opts: IngestOptions): Promise<IngestResult> {
  return db.transaction(async (tx) => {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("no key update");
    return ingestLocked(tx, userId, e, opts);
  });
}

async function ingestLocked(db: Executor, userId: string, e: CapturedEvent, opts: IngestOptions): Promise<IngestResult> {
  e = asOwnTransfer(e, await ownNamesFor(db, userId));
  const account = await resolveAccount(db, userId, e);

  // The same payment reported again with the same reference (e.g. a duplicate alert).
  // A credit with a debit's reference is the other side of a transfer, not the same payment.
  if (e.referenceId) {
    const [same] = await db
      .select({ id: transactions.id })
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          eq(transactions.referenceId, e.referenceId),
          eq(transactions.direction, e.direction),
          eq(reportedAmount, paiseToDecimal(e.amountPaise)),
          isNull(transactions.voidedAt),
        ),
      )
      .limit(1);
    if (same) return { transactionId: same.id, matchStatus: "matched_existing" };
  }

  // The same SMS again when either copy has lost its reference to masking: the bank's exact time
  // identifies it. SMS only, because card emails may print just the minute.
  if (e.sourceTimestamp && opts.captureMethod === "auto_sms") {
    const [same] = await db
      .select({ id: transactions.id })
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          account ? eq(transactions.financialAccountId, account.id) : isNull(transactions.financialAccountId),
          eq(transactions.captureMethod, "auto_sms"),
          eq(transactions.sourceTimestamp, e.sourceTimestamp),
          eq(transactions.direction, e.direction),
          eq(reportedAmount, paiseToDecimal(e.amountPaise)),
          e.referenceId ? isNull(transactions.referenceId) : undefined,
          isNull(transactions.voidedAt),
        ),
      )
      .limit(1);
    if (same) return { transactionId: same.id, matchStatus: "matched_existing" };
  }

  // A transaction already recorded another way (manual entry, another source) that looks like this one.
  const reviewReasons = [...e.uncertain];
  let possibleDuplicate = false;
  if (account) {
    const payment = { userId, accountId: account.id, amount: paiseToDecimal(e.amountPaise), direction: e.direction, date: e.transactionDate };
    if (await hasSimilar(db, payment, ne(transactions.captureMethod, opts.captureMethod))) {
      possibleDuplicate = true;
      reviewReasons.push(POSSIBLE_DUPLICATE);
    }
  } else if (e.accountLast) {
    reviewReasons.push("more than one account matches the card or account digits");
  }

  const { transaction, created } = await createTransaction(
    db,
    userId,
    {
      financialAccountId: account?.id ?? null,
      transactionDate: e.transactionDate,
      sourceTimestamp: e.sourceTimestamp,
      merchantName: e.merchant,
      originalDescription: e.description,
      amountPaise: e.amountPaise,
      currency: e.currency,
      direction: e.direction,
      transactionType: e.transactionType,
      transactionStatus: e.status,
      paymentMethod: e.paymentMethod,
      paymentApp: e.paymentApp ?? null,
      referenceId: e.referenceId,
      deduplicationKey: opts.deduplicationKey,
    },
    { captureMethod: opts.captureMethod, reviewReasons },
  );
  if (!created) return { transactionId: transaction.id, matchStatus: "matched_existing" };
  return { transactionId: transaction.id, matchStatus: possibleDuplicate ? "possible_duplicate" : "created" };
}
