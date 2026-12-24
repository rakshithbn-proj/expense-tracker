import { and, asc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { auditEvents, categories, financialAccounts, transactions, users } from "@/server/db/schema";
import { createAccount } from "@/server/finance/accounts-service";
import { explainTransaction } from "@/server/explain/service";
import { createCategory, listCategories } from "@/server/finance/categories-service";
import { upsertRule } from "@/server/finance/rules-service";
import {
  correctTransaction,
  createTransaction,
  linkRefund,
  linkTransfer,
  restoreTransaction,
  summarizeMonth,
  voidTransaction,
  type CreateTransactionInput,
} from "@/server/finance/transactions-service";
import { ingestEvent, type CapturedEvent } from "@/server/ingestion/ingest";
import { copyToSharedLogin, shareAccount } from "@/server/sharing/service";
import { createOwner, createReviewedUser } from "@/server/users";
import { closeTestDb, resetDb, testDb } from "../support/db";

let ownerId: string;
let secondId: string;
let shared: string;
let other: string;
let card: string;

const event: CapturedEvent = {
  institutionKey: "examplebank",
  institutionName: "Example Bank",
  accountType: "bank_account",
  accountLast: "4321",
  transactionDate: "2026-12-10",
  sourceTimestamp: new Date("2026-12-10T06:30:00Z"),
  merchant: "Corner Shop",
  description: "Payment to Corner Shop",
  amountPaise: 450_00,
  currency: "INR",
  direction: "debit",
  transactionType: "purchase",
  status: "posted",
  paymentMethod: "upi",
  referenceId: "TESTREF1",
  uncertain: [],
};

const share = (overrides: Partial<Parameters<typeof shareAccount>[1]> = {}) =>
  shareAccount(testDb(), { ownerEmail: "owner@example.com", withEmail: "second@example.com", digits: "4321", dryRun: false, ...overrides });

const txs = (userId: string) =>
  testDb().select().from(transactions).where(eq(transactions.userId, userId)).orderBy(asc(transactions.createdAt), asc(transactions.id));
const row = async (id: string) => (await testDb().select().from(transactions).where(eq(transactions.id, id)))[0];
const copyOf = async (id: string) => (await testDb().select().from(transactions).where(eq(transactions.copiedFromId, id)))[0];

const add = async (input: Partial<CreateTransactionInput> = {}, isSample = false, userId = ownerId) =>
  (
    await createTransaction(
      testDb(),
      userId,
      {
        financialAccountId: shared,
        transactionDate: "2026-12-10",
        amountPaise: 450_00,
        direction: "debit",
        transactionType: "purchase",
        merchantName: "Corner Shop",
        ...input,
      },
      { captureMethod: "manual", isSample },
    )
  ).transaction;

const copyUpdates = (copyId: string) =>
  testDb().select().from(auditEvents).where(and(eq(auditEvents.entityId, copyId), eq(auditEvents.action, "update_copy")));

const accountFor = async (userId: string, institutionName: string, maskedIdentifier: string, accountType: "bank_account" | "credit_card" = "bank_account") =>
  (await createAccount(testDb(), userId, { institutionName, accountName: "Main", accountType, maskedIdentifier })).id;

beforeEach(async () => {
  await resetDb();
  ownerId = (await createOwner(testDb(), "owner@example.com", "a-long-test-password")).id;
  secondId = (await createReviewedUser(testDb(), { email: "second@example.com", reviewerEmail: "owner@example.com", displayName: "Sam" })).id;
  shared = await accountFor(ownerId, "Example Bank", "4321");
  other = await accountFor(ownerId, "Other Bank", "8765");
  card = await accountFor(ownerId, "Other Bank", "1111", "credit_card");
});
afterAll(closeTestDb);

describe("new payments on a shared account", () => {
  it("records a new payment in both logins, once", async () => {
    await share();
    const a = await ingestEvent(testDb(), ownerId, event, { captureMethod: "auto_email", deduplicationKey: "gmail:1" });
    await ingestEvent(testDb(), ownerId, event, { captureMethod: "auto_email", deduplicationKey: "gmail:1" });
    const noReference = { ...event, referenceId: null, amountPaise: 75_00 };
    await ingestEvent(testDb(), ownerId, noReference, { captureMethod: "auto_email", deduplicationKey: "gmail:2" });
    await ingestEvent(testDb(), ownerId, noReference, { captureMethod: "auto_email", deduplicationKey: "gmail:2" });

    const copies = await txs(secondId);
    expect(copies).toHaveLength(2);
    const source = await row(a.transactionId);
    expect(copies[0]).toMatchObject({
      copiedFromId: a.transactionId,
      amount: "450.00",
      captureMethod: "auto_email",
      transferGroupId: null,
      deduplicationKey: `copy:${a.transactionId}`,
      merchantName: "Corner Shop",
      merchantNormalized: source.merchantNormalized,
      referenceId: "TESTREF1",
      sourceTimestamp: event.sourceTimestamp,
      createdAt: source.createdAt,
      needsReview: true,
      reviewReason: "uncategorized",
    });
    const accounts = await testDb().select().from(financialAccounts).where(eq(financialAccounts.userId, secondId));
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({ id: copies[0].financialAccountId, institutionName: "Example Bank", maskedIdentifier: "4321", shareWithUserId: null });
    const audit = await testDb().select().from(auditEvents).where(and(eq(auditEvents.entityId, copies[0].id), eq(auditEvents.userId, secondId)));
    expect(audit.map((e) => e.action)).toEqual(["copy"]);
  });

  it("uses the second login's own account when it already has one", async () => {
    const theirs = await accountFor(secondId, "EXAMPLE BANK", "4321");
    await accountFor(secondId, "Example Bank", "4321", "credit_card");
    await share();
    expect((await copyOf((await add()).id)).financialAccountId).toBe(theirs);
  });

  it("leaves payments on other accounts in one login", async () => {
    await share();
    await add({ financialAccountId: other });
    await add({ financialAccountId: null });
    await add({}, true);
    expect(await txs(secondId)).toHaveLength(0);
  });

  it("never copies the second login's payments back", async () => {
    await share();
    await ingestEvent(testDb(), secondId, event, { captureMethod: "auto_email", deduplicationKey: "gmail:1" });
    expect(await txs(secondId)).toHaveLength(1);
    expect(await txs(ownerId)).toHaveLength(0);
  });

  it("copies a rule's category and why", async () => {
    await share();
    const farm = await createCategory(testDb(), ownerId, { name: "Farm" });
    await upsertRule(testDb(), ownerId, { matchType: "merchant_contains", matchValue: "corner", categoryId: farm.id, reason: "Tools" });
    const source = await add();
    const copy = await copyOf(source.id);
    expect(copy).toMatchObject({ reason: "Tools", categorySource: "rule", needsReview: false });
    expect(copy.explainedAt?.toISOString()).toBe(source.explainedAt);
    const theirs = (await listCategories(testDb(), secondId)).find((c) => c.id === copy.categoryId);
    expect(theirs?.name).toBe("Farm");
  });

  it("reuses a category in different case, and adds a missing one once", async () => {
    await share();
    await createCategory(testDb(), secondId, { name: "farm" });
    const farm = await createCategory(testDb(), ownerId, { name: "Farm" });
    const pets = await createCategory(testDb(), ownerId, { name: "Pets" });
    await add({ categoryId: farm.id });
    // At once: both would add "Pets".
    await Promise.all([add({ categoryId: pets.id }), add({ categoryId: pets.id })]);
    const names = (await listCategories(testDb(), secondId)).map((c) => c.name.toLowerCase());
    expect(names.filter((n) => n === "farm")).toHaveLength(1);
    expect(names.filter((n) => n === "pets")).toHaveLength(1);
    expect((await txs(secondId)).every((t) => t.categoryId)).toBe(true);
  });

  it("matches a renamed default category by its key", async () => {
    await share();
    const mine = (await listCategories(testDb(), ownerId)).find((c) => c.systemKey === "groceries")!;
    await testDb().update(categories).set({ name: "Kirana" }).where(and(eq(categories.userId, secondId), eq(categories.systemKey, "groceries")));
    const copy = await copyOf((await add({ categoryId: mine.id })).id);
    expect((await listCategories(testDb(), secondId)).find((c) => c.id === copy.categoryId)?.name).toBe("Kirana");
  });

  it("doesn't flag an unpaired card payment in the copy", async () => {
    await share();
    const source = await add({ transactionType: "card_settlement" });
    expect(source.needsReview).toBe(true);
    expect(await copyOf(source.id)).toMatchObject({ transactionType: "card_settlement", needsReview: false, reviewReason: null });
  });
});

describe("possible duplicates", () => {
  const DUPLICATE = "possible duplicate of a transaction already recorded";

  it("keeps the warning when the owner's typed payment and its bank alert are both copied", async () => {
    await share();
    const typed = await add();
    const alert = await ingestEvent(testDb(), ownerId, event, { captureMethod: "auto_email", deduplicationKey: "gmail:1" });
    expect(alert.matchStatus).toBe("possible_duplicate");
    expect(await copyOf(alert.transactionId)).toMatchObject({ needsReview: true, reviewReason: `${DUPLICATE}; uncategorized` });
    expect((await copyOf(typed.id)).reviewReason).toBe("uncategorized");

    // Answering says what it was for, not whether it's a duplicate.
    const shopping = (await listCategories(testDb(), ownerId)).find((c) => c.name === "Shopping")!.id;
    await explainTransaction(testDb(), ownerId, alert.transactionId, { categoryId: shopping, reason: "Gift" });
    const answered = await copyOf(alert.transactionId);
    expect(answered).toMatchObject({ reason: "Gift", needsReview: true });
    expect(answered.reviewReason).toContain(DUPLICATE);

    // Voids stay local, so the warning is what tells the second login.
    await voidTransaction(testDb(), ownerId, typed.id, "duplicate");
    expect(await copyOf(alert.transactionId)).toEqual(answered);
    expect((await copyOf(typed.id)).voidedAt).toBeNull();
  });

  it("keeps the warning on past payments, without the owner's other reasons", async () => {
    await add({ transactionType: "card_settlement" });
    const alert = await ingestEvent(testDb(), ownerId, { ...event, transactionType: "card_settlement" }, { captureMethod: "auto_email", deduplicationKey: "gmail:1" });
    expect((await row(alert.transactionId)).reviewReason).toBe(`${DUPLICATE}; transfer side not matched`);
    await share();
    expect(await copyOf(alert.transactionId)).toMatchObject({ needsReview: true, reviewReason: DUPLICATE });
  });

  it("flags a copy of a payment the second login already has", async () => {
    const theirs = await accountFor(secondId, "Example Bank", "4321");
    await share();
    const farm = await createCategory(testDb(), ownerId, { name: "Farm" });
    const own = await add({ financialAccountId: theirs, transactionDate: "2026-12-09" }, false, secondId);
    await correctTransaction(testDb(), secondId, own.id, { amountPaise: 200_00 });
    const source = await add({ categoryId: farm.id });
    expect(await copyOf(source.id)).toMatchObject({ needsReview: true, reviewReason: DUPLICATE });
    expect(source.needsReview).toBe(false);

    for (const different of [{ amountPaise: 451_00 }, { transactionDate: "2026-12-11" }, { direction: "credit", transactionType: "income" }] as const) {
      const other = await add({ categoryId: farm.id, ...different });
      expect(await copyOf(other.id)).toMatchObject({ needsReview: false, reviewReason: null });
    }
    await voidTransaction(testDb(), secondId, own.id, "typed twice");
    expect((await copyOf((await add({ categoryId: farm.id })).id)).needsReview).toBe(false);
  });

  it("doesn't flag two equal payments copied from the owner", async () => {
    const past = [await add(), await add()];
    await share();
    const later = [await add(), await add()];
    for (const t of [...past, ...later]) expect((await copyOf(t.id)).reviewReason).toBe("uncategorized");
  });
});

describe("links made automatically", () => {
  it("keeps refund and reversal links between copies", async () => {
    await share();
    const bought = await add();
    const refund = await add({ direction: "credit", transactionType: "refund", amountPaise: 100_00 });
    expect(refund.parentTransactionId).toBe(bought.id);
    expect((await copyOf(refund.id)).parentTransactionId).toBe((await copyOf(bought.id)).id);

    const undone = await add({ merchantName: "Book Stall", amountPaise: 900_00 });
    const reversal = await add({ merchantName: "Book Stall", amountPaise: 900_00, direction: "credit", transactionType: "reversal" });
    expect(reversal.parentTransactionId).toBe(undone.id);
    const undoneCopy = await copyOf(undone.id);
    expect(undoneCopy.transactionStatus).toBe("reversed");
    expect(await copyUpdates(undoneCopy.id)).toHaveLength(1);
    expect((await copyOf(reversal.id)).parentTransactionId).toBe(undoneCopy.id);
    expect((await summarizeMonth(testDb(), secondId, "2026-12")).netSpendPaise).toBe(350_00);
  });

  it("updates an earlier copy when a payment on another account pairs with it or reverses it", async () => {
    await share();
    const billPaid = await add({ amountPaise: 5000_00, merchantName: "Card Bill" });
    const undone = await add({ amountPaise: 700_00, merchantName: "Book Stall" });
    expect((await summarizeMonth(testDb(), secondId, "2026-12")).netSpendPaise).toBe(5700_00);

    await add({ financialAccountId: card, amountPaise: 5000_00, merchantName: "Payment received", direction: "credit", transactionType: "card_settlement" });
    await add({ financialAccountId: null, amountPaise: 700_00, merchantName: "Book Stall", direction: "credit", transactionType: "reversal" });

    expect(await copyOf(billPaid.id)).toMatchObject({ transactionType: "card_settlement", transferGroupId: null, needsReview: false, reviewReason: null });
    expect(await copyOf(undone.id)).toMatchObject({ transactionType: "purchase", transactionStatus: "reversed" });
    expect(await txs(secondId)).toHaveLength(2);
    expect((await summarizeMonth(testDb(), secondId, "2026-12")).netSpendPaise).toBe(0);
  });

  it("keeps any other review reason when pairing changes a copy", async () => {
    await share();
    const billPaid = await add({ amountPaise: 5000_00 });
    await testDb().update(transactions).set({ reviewReason: "check this" }).where(eq(transactions.copiedFromId, billPaid.id));
    await add({ financialAccountId: card, amountPaise: 5000_00, direction: "credit", transactionType: "card_settlement" });
    expect(await copyOf(billPaid.id)).toMatchObject({ transactionType: "card_settlement", needsReview: true, reviewReason: "check this" });
  });

  it("records no update when pairing leaves the type as it was", async () => {
    await share();
    const sent = await add({ amountPaise: 400_00, transactionType: "internal_transfer" });
    await add({ financialAccountId: other, amountPaise: 400_00, direction: "credit", transactionType: "internal_transfer" });
    expect((await row(sent.id)).transferGroupId).not.toBeNull();
    expect(await copyUpdates((await copyOf(sent.id)).id)).toHaveLength(0);
  });

  it("doesn't change the type of a copy its owner has retyped, linked or voided", async () => {
    await share();
    const billPaid = await add({ amountPaise: 5000_00 });
    const retyped = await copyOf(billPaid.id);
    await correctTransaction(testDb(), secondId, retyped.id, { transactionType: "investment" });

    await add({ amountPaise: 900_00 });
    const received = await add({ amountPaise: 600_00, direction: "credit", transactionType: "income" });
    const linked = await copyOf(received.id);
    await correctTransaction(testDb(), secondId, linked.id, { transactionType: "refund" });
    const bought = (await txs(secondId)).find((t) => t.amount === "900.00")!;
    await linkRefund(testDb(), secondId, linked.id, bought.id);

    const alsoPaid = await add({ amountPaise: 7000_00 });
    const voided = await copyOf(alsoPaid.id);
    await voidTransaction(testDb(), secondId, voided.id, "not mine");

    const ids = [retyped.id, linked.id, voided.id];
    const before = await Promise.all(ids.map(row));
    await add({ financialAccountId: card, amountPaise: 5000_00, direction: "credit", transactionType: "card_settlement" });
    await add({ financialAccountId: other, amountPaise: 600_00, transactionType: "internal_transfer" });
    await add({ financialAccountId: card, amountPaise: 7000_00, direction: "credit", transactionType: "card_settlement" });
    // The owner's side did pair each time.
    for (const id of [billPaid.id, received.id, alsoPaid.id]) expect((await row(id)).transferGroupId).not.toBeNull();
    expect(await Promise.all(ids.map(row))).toEqual(before);
  });

  it("doesn't link a refund to a voided copy, but does link a reversal", async () => {
    await share();
    const bought = await add();
    await voidTransaction(testDb(), secondId, (await copyOf(bought.id)).id, "not mine");
    const refund = await add({ direction: "credit", transactionType: "refund", amountPaise: 100_00 });
    expect(refund.parentTransactionId).toBe(bought.id);
    expect((await copyOf(refund.id)).parentTransactionId).toBeNull();

    const undone = await add({ merchantName: "Book Stall", amountPaise: 900_00 });
    const undoneCopy = await copyOf(undone.id);
    await voidTransaction(testDb(), secondId, undoneCopy.id, "not mine");
    const reversal = await add({ merchantName: "Book Stall", amountPaise: 900_00, direction: "credit", transactionType: "reversal" });
    expect((await copyOf(reversal.id)).parentTransactionId).toBe(undoneCopy.id);
  });

  it("keeps later edits, links and voids in the login where they're made", async () => {
    await share();
    const source = await add();
    const copy = await copyOf(source.id);
    await correctTransaction(testDb(), ownerId, source.id, { amountPaise: 200_00, notes: "mine", transactionType: "investment" });
    await voidTransaction(testDb(), ownerId, source.id, "mistake");
    expect(await row(copy.id)).toEqual(copy);

    const sent = await add({ amountPaise: 800_00 });
    const received = await add({ financialAccountId: other, amountPaise: 800_00, direction: "credit", transactionType: "income" });
    await linkTransfer(testDb(), ownerId, sent.id, received.id);
    expect((await copyOf(sent.id)).transactionType).toBe("purchase");

    const kept = await add({ amountPaise: 30_00 });
    await voidTransaction(testDb(), secondId, (await copyOf(kept.id)).id, "not mine");
    expect((await row(kept.id)).voidedAt).toBeNull();
  });
});

describe("payments that reach the shared account later", () => {
  it("copies a payment moved onto it, once, and keeps the copy when it's moved off", async () => {
    await share();
    const source = await add({ financialAccountId: null });
    expect(await txs(secondId)).toHaveLength(0);
    await correctTransaction(testDb(), ownerId, source.id, { financialAccountId: shared, notes: "found it" });
    const copy = await copyOf(source.id);
    expect(copy).toMatchObject({ userId: secondId, notes: "found it" });

    await correctTransaction(testDb(), ownerId, source.id, { financialAccountId: other });
    await correctTransaction(testDb(), ownerId, source.id, { financialAccountId: shared, notes: "again" });
    expect(await txs(secondId)).toEqual([copy]);
  });

  it("copies a payment restored on it", async () => {
    const source = await add();
    await voidTransaction(testDb(), ownerId, source.id, "mistake");
    await share();
    expect(await txs(secondId)).toHaveLength(0);
    await restoreTransaction(testDb(), ownerId, source.id);
    expect((await txs(secondId)).map((t) => t.copiedFromId)).toEqual([source.id]);
  });

  it("leaves an existing copy alone, even a voided one, when the payment is edited or restored", async () => {
    await share();
    const source = await add();
    await voidTransaction(testDb(), secondId, (await copyOf(source.id)).id, "not mine");
    const copy = await copyOf(source.id);
    await correctTransaction(testDb(), ownerId, source.id, { financialAccountId: shared, notes: "mine" });
    await voidTransaction(testDb(), ownerId, source.id, "mistake");
    await restoreTransaction(testDb(), ownerId, source.id);
    expect(await txs(secondId)).toEqual([copy]);
  });
});

describe("sharing an account", () => {
  // Three to copy: answered, edited and unanswered. Two not to: voided and sample.
  async function past() {
    const farm = await createCategory(testDb(), ownerId, { name: "Farm" });
    const answered = await add();
    await correctTransaction(testDb(), ownerId, answered.id, { categoryId: farm.id, reason: "Seeds", markExplained: true, markReviewed: true });
    const edited = await add({ amountPaise: 900_00 });
    await correctTransaction(testDb(), ownerId, edited.id, { amountPaise: 300_00 });
    const plain = await add({ amountPaise: 60_00 });
    await voidTransaction(testDb(), ownerId, (await add({ amountPaise: 70_00 })).id, "mistake");
    await add({ amountPaise: 80_00 }, true);
    await testDb().update(transactions).set({ createdAt: new Date("2026-11-02T03:04:05Z") }).where(eq(transactions.id, plain.id));
    return { answered, edited, plain };
  }

  it("copies past payments with answers and edited amounts, but not voided or sample ones", async () => {
    const { answered, edited, plain } = await past();
    expect(await share()).toEqual({ account: "Main", past: 3, copied: 3 });
    expect(await txs(secondId)).toHaveLength(3);
    expect(await copyOf(answered.id)).toMatchObject({ reason: "Seeds", needsReview: false, explainedAt: (await row(answered.id)).explainedAt });
    expect(await copyOf(edited.id)).toMatchObject({ amount: "300.00", originalAmount: "900.00" });
    expect(await copyOf(plain.id)).toMatchObject({ explainedAt: null, createdAt: new Date("2026-11-02T03:04:05Z"), reviewReason: "uncategorized" });
  });

  it("copies past links, whichever side was recorded first", async () => {
    const bought = await add();
    const refund = await add({ direction: "credit", transactionType: "refund", amountPaise: 100_00 });
    await testDb().update(transactions).set({ createdAt: new Date("2026-11-01T00:00:00Z") }).where(eq(transactions.id, refund.id));
    await share();
    expect((await copyOf(refund.id)).parentTransactionId).toBe((await copyOf(bought.id)).id);
  });

  it("adds nothing when run again", async () => {
    await past();
    await share();
    expect(await share()).toEqual({ account: "Main", past: 0, copied: 0 });
    expect(await txs(secondId)).toHaveLength(3);
  });

  it("dry run changes nothing", async () => {
    await past();
    expect(await share({ dryRun: true })).toEqual({ account: "Main", past: 3, copied: 0 });
    expect(await txs(secondId)).toHaveLength(0);
    expect(await testDb().select().from(financialAccounts).where(eq(financialAccounts.userId, secondId))).toHaveLength(0);
    const [account] = await testDb().select().from(financialAccounts).where(eq(financialAccounts.id, shared));
    expect(account.shareWithUserId).toBeNull();
  });

  it("refuses digits matching no account or several, and a login it doesn't review", async () => {
    await add();
    await expect(share({ digits: "9999" })).rejects.toThrow(/No account/);
    await expect(share({ digits: "" })).rejects.toThrow(/No account/);
    await expect(share({ withEmail: "nobody@example.com" })).rejects.toThrow(/No user/);
    await expect(share({ withEmail: "owner@example.com" })).rejects.toThrow(/review/);
    await expect(share({ ownerEmail: "second@example.com", withEmail: "owner@example.com" })).rejects.toThrow(/review/);
    await testDb().insert(users).values({ email: "third@example.com", passwordHash: "x" });
    await expect(share({ withEmail: "third@example.com" })).rejects.toThrow(/review/);
    await accountFor(ownerId, "Third Bank", "4321");
    await expect(share()).rejects.toThrow(/more than one/i);
    expect(await txs(secondId)).toHaveLength(0);
  });

  it("refuses to move an account already shared with someone else", async () => {
    await share();
    await createReviewedUser(testDb(), { email: "third@example.com", reviewerEmail: "owner@example.com", displayName: "Mum" });
    await expect(share({ withEmail: "third@example.com" })).rejects.toThrow(/already shared/);
  });

  it("waits for a payment being recorded, then copies it", async () => {
    let sharing!: ReturnType<typeof share>;
    let settled = false;
    const id = await testDb().transaction(async (tx) => {
      const [inFlight] = await tx
        .insert(transactions)
        .values({ userId: ownerId, financialAccountId: shared, transactionDate: "2026-12-10", amount: "10.00", direction: "debit", transactionType: "purchase", captureMethod: "manual" })
        .returning();
      sharing = share().finally(() => (settled = true));
      await new Promise((r) => setTimeout(r, 300));
      expect(settled).toBe(false);
      return inFlight.id;
    });
    expect((await sharing).copied).toBe(1);
    expect(await copyOf(id)).toBeDefined();
  });

  it("waits for a pairing that is changing a past payment, then copies the result", async () => {
    const { id } = await add();
    let sharing!: ReturnType<typeof share>;
    await testDb().transaction(async (tx) => {
      await tx.update(transactions).set({ transactionType: "card_settlement" }).where(eq(transactions.id, id));
      sharing = share();
      await new Promise((r) => setTimeout(r, 300));
    });
    await sharing;
    expect((await copyOf(id)).transactionType).toBe("card_settlement");
  });

  it("waits for a payment being restored, then copies it", async () => {
    const { id } = await add();
    await voidTransaction(testDb(), ownerId, id, "mistake");
    let sharing!: ReturnType<typeof share>;
    // What restoreTransaction() does, held open.
    await testDb().transaction(async (tx) => {
      await tx.update(transactions).set({ voidedAt: null }).where(eq(transactions.id, id));
      expect(await copyToSharedLogin(tx, id)).toBeNull();
      sharing = share();
      await new Promise((r) => setTimeout(r, 300));
    });
    expect((await sharing).copied).toBe(1);
  });

  it("neither misses nor doubles payments that arrive while it runs", async () => {
    for (let i = 1; i <= 10; i++) await add({ amountPaise: i * 100 });
    const adding = [11, 12, 13, 14, 15, 16].map((i) => add({ amountPaise: i * 100 }));
    await Promise.all([share(), ...adding]);
    expect((await txs(secondId)).map((t) => t.copiedFromId).sort()).toEqual((await txs(ownerId)).map((t) => t.id).sort());
  });
});
