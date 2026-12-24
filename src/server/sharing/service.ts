import "server-only";
import { and, asc, desc, eq, isNull, ne, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { TransactionType } from "@/lib/finance-types";
import { recordAudit } from "@/server/audit";
import type { Database } from "@/server/db/client";
import { categories, financialAccounts, transactions, users } from "@/server/db/schema";
import { createAccount } from "@/server/finance/accounts-service";
import type { Executor } from "@/server/finance/db-types";
import { hasSimilar, POSSIBLE_DUPLICATE } from "@/server/finance/duplicates";

// Linked copies of a shared account's transactions, owned by a second login. Don't import the
// transactions or explain service here: both import this file.

type Account = typeof financialAccounts.$inferSelect;

// The target's category with the same meaning: same default category, else same name in any case,
// else a new one.
export async function matchCategoryFor(tx: Executor, targetUserId: string, sourceCategoryId: string | null): Promise<string | null> {
  if (!sourceCategoryId) return null;
  const [source] = await tx.select().from(categories).where(eq(categories.id, sourceCategoryId));
  if (!source) return null;

  const sameKey = source.systemKey ? eq(categories.systemKey, source.systemKey) : sql`false`;
  const find = async () => {
    const [match] = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.userId, targetUserId), or(sameKey, sql`lower(${categories.name}) = lower(${source.name})`)))
      .orderBy(desc(sql`coalesce(${sameKey}, false)`), desc(eq(categories.name, source.name)), asc(categories.createdAt))
      .limit(1);
    return match?.id ?? null;
  };

  const existing = await find();
  if (existing) return existing;
  const [added] = await tx
    .insert(categories)
    .values({ userId: targetUserId, name: source.name, systemKey: source.systemKey })
    .onConflictDoNothing()
    .returning({ id: categories.id });
  // Another payment added it a moment ago.
  if (!added) return find();
  await recordAudit(tx, { userId: targetUserId, entityType: "category", entityId: added.id, action: "create" });
  return added.id;
}

async function matchAccountFor(tx: Executor, targetUserId: string, source: Account): Promise<string> {
  const [match] = await tx
    .select({ id: financialAccounts.id })
    .from(financialAccounts)
    .where(
      and(
        eq(financialAccounts.userId, targetUserId),
        sql`lower(${financialAccounts.institutionName}) = lower(${source.institutionName})`,
        eq(financialAccounts.accountType, source.accountType),
        eq(financialAccounts.maskedIdentifier, source.maskedIdentifier!),
      ),
    )
    .orderBy(asc(financialAccounts.createdAt))
    .limit(1);
  return match?.id ?? (await createAccount(tx, targetUserId, source)).id;
}

export async function findCopy(tx: Executor, sourceId: string) {
  const [copy] = await tx
    .select({ id: transactions.id, userId: transactions.userId, explainedAt: transactions.explainedAt, voidedAt: transactions.voidedAt })
    .from(transactions)
    .where(eq(transactions.copiedFromId, sourceId));
  return copy ?? null;
}

// Automatic linking can change an earlier payment, which would leave its copy counted as spending.
// These two carry over only that change, and leave alone a copy its owner has paired.
export async function markCopyReversed(tx: Executor, sourceId: string): Promise<void> {
  const [copy] = await tx
    .update(transactions)
    .set({ transactionStatus: "reversed", updatedAt: new Date() })
    .where(and(eq(transactions.copiedFromId, sourceId), isNull(transactions.transferGroupId), ne(transactions.transactionStatus, "reversed")))
    .returning({ id: transactions.id, userId: transactions.userId });
  if (copy) await auditUpdate(tx, copy, { transactionStatus: "reversed" });
}

// `from` is the source's type before pairing: a copy with another type was corrected by its owner.
export async function retypeCopy(tx: Executor, sourceId: string, from: TransactionType, to: "card_settlement" | "internal_transfer"): Promise<void> {
  if (from === to) return;
  const [copy] = await tx
    .update(transactions)
    .set({
      transactionType: to,
      // No longer spending, so it needs no category.
      needsReview: sql`${transactions.needsReview} and ${transactions.reviewReason} is distinct from 'uncategorized'`,
      reviewReason: sql`nullif(${transactions.reviewReason}, 'uncategorized')`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(transactions.copiedFromId, sourceId),
        eq(transactions.transactionType, from),
        isNull(transactions.voidedAt),
        isNull(transactions.parentTransactionId),
        isNull(transactions.transferGroupId),
      ),
    )
    .returning({ id: transactions.id, userId: transactions.userId });
  if (copy) await auditUpdate(tx, copy, { transactionType: to });
}

const auditUpdate = (tx: Executor, copy: { id: string; userId: string }, metadata: Record<string, string>) =>
  recordAudit(tx, { userId: copy.userId, entityType: "transaction", entityId: copy.id, action: "update_copy", metadata });

// Copies one transaction into the login its account is shared with. Safe to call again.
export async function copyToSharedLogin(tx: Executor, sourceId: string): Promise<string | null> {
  // Locked, so a pairing that changes this row meanwhile either is copied or finds the copy.
  const [source] = await tx.select().from(transactions).where(eq(transactions.id, sourceId)).for("no key update");
  if (!source?.financialAccountId || source.voidedAt || source.isSample) return null;
  // Waits while shareAccount() runs, and makes it wait for us, so neither misses this transaction.
  const [account] = await tx.select().from(financialAccounts).where(eq(financialAccounts.id, source.financialAccountId)).for("key share");
  const userId = account.shareWithUserId;
  if (!userId) return null;
  const existing = await findCopy(tx, sourceId);
  if (existing) return existing.id;

  const parentCopy = source.parentTransactionId ? await findCopy(tx, source.parentTransactionId) : null;
  // A reversal still links to a voided parent: unlinked, it would lower spending by itself.
  const linkParent = parentCopy?.userId === userId && (!parentCopy.voidedAt || source.transactionType === "reversal");
  const financialAccountId = await matchAccountFor(tx, userId, account);
  // A duplicate is copied with its warning, because voiding it later only voids it in one login.
  // Other review reasons, like pairing, are about the owner's records.
  const reasons = (source.needsReview && source.reviewReason ? source.reviewReason.split("; ") : []).filter((r) => r === POSSIBLE_DUPLICATE || r === "uncategorized");
  // This login may have recorded the payment itself. Other copies are the owner's separate payments.
  const payment = { userId, accountId: financialAccountId, amount: source.originalAmount ?? source.amount, direction: source.direction, date: source.transactionDate };
  if (!reasons.includes(POSSIBLE_DUPLICATE) && (await hasSimilar(tx, payment, isNull(transactions.copiedFromId)))) reasons.unshift(POSSIBLE_DUPLICATE);
  const [copy] = await tx
    .insert(transactions)
    .values({
      ...source,
      id: undefined,
      userId,
      financialAccountId,
      categoryId: await matchCategoryFor(tx, userId, source.categoryId),
      parentTransactionId: linkParent ? parentCopy.id : null,
      transferGroupId: null,
      deduplicationKey: `copy:${source.id}`,
      copiedFromId: source.id,
      needsReview: reasons.length > 0,
      reviewReason: reasons.join("; ") || null,
      updatedAt: new Date(),
    })
    .returning({ id: transactions.id });
  await recordAudit(tx, { userId, entityType: "transaction", entityId: copy.id, action: "copy" });
  if (source.transactionType === "reversal" && source.parentTransactionId) {
    await markCopyReversed(tx, source.parentTransactionId);
  }
  return copy.id;
}

// Shares the owner's account with a login they review: past transactions are copied now, and
// createTransaction() copies new ones. `past` counts those that had no copy yet.
export async function shareAccount(
  db: Database,
  input: { ownerEmail: string; withEmail: string; digits: string; dryRun: boolean },
): Promise<{ account: string; past: number; copied: number }> {
  return db.transaction(async (tx) => {
    const byEmail = async (email: string) => {
      const [user] = await tx.select().from(users).where(eq(users.email, email.trim().toLowerCase()));
      if (!user) throw new Error(`No user with the email ${email}.`);
      return user;
    };
    const owner = await byEmail(input.ownerEmail);
    const target = await byEmail(input.withEmail);
    if (target.reviewerId !== owner.id) throw new Error("An account can only be shared with a login its owner reviews.");

    // FOR UPDATE, because a new transaction's foreign key holds a key-share lock on its account:
    // this waits for any being recorded, and later ones wait and then see the account is shared.
    const [account, second] = await tx
      .select()
      .from(financialAccounts)
      .where(and(eq(financialAccounts.userId, owner.id), eq(financialAccounts.maskedIdentifier, input.digits.trim())))
      .for("update");
    if (!account) throw new Error("No account has those last digits.");
    if (second) throw new Error("More than one account has those last digits.");
    if (account.shareWithUserId && account.shareWithUserId !== target.id) throw new Error("That account is already shared with another login.");

    const copies = alias(transactions, "copies");
    const past = await tx
      .select({ id: transactions.id })
      .from(transactions)
      .where(
        and(
          eq(transactions.financialAccountId, account.id),
          isNull(transactions.voidedAt),
          eq(transactions.isSample, false),
          notExists(tx.select({ id: copies.id }).from(copies).where(eq(copies.copiedFromId, transactions.id))),
        ),
      )
      // Originals first, so refunds and reversals find their parent's copy.
      .orderBy(sql`${transactions.parentTransactionId} is not null`, asc(transactions.createdAt));
    if (input.dryRun) return { account: account.accountName, past: past.length, copied: 0 };

    await tx.update(financialAccounts).set({ shareWithUserId: target.id, updatedAt: new Date() }).where(eq(financialAccounts.id, account.id));
    // Now, so that two new payments arriving together don't each create it.
    await matchAccountFor(tx, target.id, account);
    let copied = 0;
    for (const { id } of past) if (await copyToSharedLogin(tx, id)) copied++;
    await recordAudit(tx, { userId: owner.id, entityType: "account", entityId: account.id, action: "share", metadata: { withUserId: target.id, copied } });
    return { account: account.accountName, past: past.length, copied };
  });
}
