import { asc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { categories, categoryRules, transactions } from "@/server/db/schema";
import { NotFoundError } from "@/server/errors";
import { explainAsReviewer, explainTransaction, getExplainSettings, listForReviewer, listToExplain, takeDuePrompt, updateExplainSettings } from "@/server/explain/service";
import { createAccount } from "@/server/finance/accounts-service";
import { createCategory, listCategories } from "@/server/finance/categories-service";
import { correctTransaction, createTransaction, restoreTransaction, summarizeMonth, voidTransaction, type CreateTransactionInput } from "@/server/finance/transactions-service";
import { shareAccount } from "@/server/sharing/service";
import { createOwner, createReviewedUser } from "@/server/users";
import { closeTestDb, resetDb, testDb } from "../support/db";

let ownerId: string;
let secondId: string;
let shared: string;
// Minutes after both logins started asking.
let start: number;
const at = (minutes: number) => new Date(start + minutes * 60_000);

const capture = async (userId: string, minutes: number, input: Partial<CreateTransactionInput> = {}) => {
  const { transaction } = await createTransaction(
    testDb(),
    userId,
    { transactionDate: "2026-12-10", amountPaise: 450_00, direction: "debit", transactionType: "purchase", merchantName: "Corner Shop", ...input },
    { captureMethod: "auto_email" },
  );
  for (const same of [eq(transactions.id, transaction.id), eq(transactions.copiedFromId, transaction.id)]) {
    await testDb().update(transactions).set({ createdAt: at(minutes) }).where(same);
  }
  return transaction;
};
const captureShared = (minutes: number, input: Partial<CreateTransactionInput> = {}) => capture(ownerId, minutes, { financialAccountId: shared, ...input });

const row = async (id: string) => (await testDb().select().from(transactions).where(eq(transactions.id, id)))[0];
const copyOf = async (id: string) => (await testDb().select().from(transactions).where(eq(transactions.copiedFromId, id)))[0];
const categoryName = async (id: string | null) => (await testDb().select().from(categories).where(eq(categories.id, id!)))[0].name;
const categoryId = async (userId: string, name: string) => (await listCategories(testDb(), userId)).find((c) => c.name === name)!.id;
const rules = () => testDb().select().from(categoryRules).orderBy(asc(categoryRules.createdAt));
const waitingIds = async (userId: string) => (await listForReviewer(testDb(), userId, at(60))).map((i) => i.id);

beforeEach(async () => {
  await resetDb();
  ownerId = (await createOwner(testDb(), "owner@example.com", "a-long-test-password")).id;
  secondId = (await createReviewedUser(testDb(), { email: "second@example.com", reviewerEmail: "owner@example.com", displayName: "Sam" })).id;
  const { askFrom } = await getExplainSettings(testDb(), secondId);
  await getExplainSettings(testDb(), ownerId, askFrom);
  start = askFrom.getTime() + 1000;
  shared = (await createAccount(testDb(), ownerId, { institutionName: "Example Bank", accountName: "Main", accountType: "bank_account", maskedIdentifier: "4321" })).id;
  await shareAccount(testDb(), { ownerEmail: "owner@example.com", withEmail: "second@example.com", digits: "4321", dryRun: false });
});
afterAll(closeTestDb);

describe("what the reviewer is asked", () => {
  it("lists both logins' payments oldest first, naming the second person", async () => {
    const ownPayment = await capture(ownerId, 10);
    const secondPayment = await capture(secondId, 5);
    const items = await listForReviewer(testDb(), ownerId, at(60));
    expect(items.map((i) => i.id)).toEqual([secondPayment.id, ownPayment.id]);
    expect(items[0].label).toMatch(/^Sam · ₹/);
    expect(items[1].label).toMatch(/^₹/);
    expect(items.map((i) => i.userId)).toEqual([secondId, ownerId]);
    expect(items[0].capturedAt).toEqual(at(5));
    // The second login's own page doesn't name them.
    expect((await listToExplain(testDb(), secondId, at(60)))[0].label).toMatch(/^₹/);
  });

  it("asks about the second login's cash withdrawals but not the owner's", async () => {
    const cash = { transactionType: "cash_withdrawal", merchantName: "ATM", paymentMethod: "cash" } as const;
    await capture(ownerId, 1, cash);
    const withdrawal = await capture(secondId, 2, cash);
    expect(await waitingIds(ownerId)).toEqual([withdrawal.id]);

    const before = await summarizeMonth(testDb(), secondId, "2026-12");
    await explainAsReviewer(testDb(), ownerId, withdrawal.id, { categoryName: "Shopping", reason: "Market" });
    expect(await row(withdrawal.id)).toMatchObject({ transactionType: "cash_withdrawal", reason: "Market", explainedAt: expect.any(Date) });
    expect((await summarizeMonth(testDb(), secondId, "2026-12")).netSpendPaise).toBe(before.netSpendPaise);
  });

  it("categorises the next withdrawal after one is remembered, and doesn't ask again", async () => {
    const cash = { transactionType: "cash_withdrawal", merchantName: "ATM withdrawal", paymentMethod: "cash" } as const;
    const first = await capture(secondId, 1, cash);
    await explainAsReviewer(testDb(), ownerId, first.id, { categoryName: "Shopping", reason: "Market", remember: true });
    const next = await capture(secondId, 2, cash);
    expect(await row(next.id)).toMatchObject({
      transactionType: "cash_withdrawal",
      categoryId: await categoryId(secondId, "Shopping"),
      categorySource: "rule",
      reason: "Market",
      explainedAt: expect.any(Date),
      reviewReason: "account unknown",
    });
    expect(await waitingIds(ownerId)).toEqual([]);
    expect(await summarizeMonth(testDb(), secondId, "2026-12")).toMatchObject({ netSpendPaise: 0, byCategory: {}, cashWithdrawalPaise: 900_00 });

    // One that matches no rule is still only asked about, not flagged.
    const unknown = await capture(secondId, 3, { ...cash, merchantName: "Village Kiosk" });
    expect(await row(unknown.id)).toMatchObject({ categoryId: null, reviewReason: "account unknown" });
    expect(await waitingIds(ownerId)).toEqual([unknown.id]);
  });

  it("asks once about a cash withdrawal on the shared account, for the second login", async () => {
    const t = await captureShared(1, { transactionType: "cash_withdrawal", merchantName: "ATM" });
    const { id: copyId } = await copyOf(t.id);
    const items = await listForReviewer(testDb(), ownerId, at(60));
    expect(items.map((i) => i.id)).toEqual([copyId]);
    expect(items[0].label).toMatch(/^Sam · ₹/);

    await explainAsReviewer(testDb(), ownerId, copyId, { categoryName: "Shopping", reason: "Market" });
    expect(await row(copyId)).toMatchObject({ transactionType: "cash_withdrawal", categoryId: await categoryId(secondId, "Shopping"), reason: "Market" });
    expect(await row(t.id)).toMatchObject({ categoryId: null, reason: null, explainedAt: null });
    expect(await waitingIds(ownerId)).toEqual([]);
  });

  it("asks about a copy only once its original isn't waiting", async () => {
    const voided = await captureShared(1);
    const retyped = await captureShared(2);
    const waiting = await captureShared(3);
    expect(await waitingIds(ownerId)).toEqual([voided.id, retyped.id, waiting.id]);

    await voidTransaction(testDb(), ownerId, voided.id, "not mine");
    await correctTransaction(testDb(), ownerId, retyped.id, { transactionType: "investment" });
    const [voidedCopy, retypedCopy] = [await copyOf(voided.id), await copyOf(retyped.id)];
    expect(await waitingIds(ownerId)).toEqual([voidedCopy.id, retypedCopy.id, waiting.id]);

    await explainAsReviewer(testDb(), ownerId, voidedCopy.id, { categoryName: "Shopping" });
    expect(await row(voided.id)).toMatchObject({ categoryId: null, explainedAt: null });

    // Answered while its copy was voided, so the copy missed the answer.
    const { id: missedId } = await copyOf(waiting.id);
    await voidTransaction(testDb(), secondId, missedId, "mistake");
    await explainAsReviewer(testDb(), ownerId, waiting.id, { categoryName: "Shopping" });
    await restoreTransaction(testDb(), secondId, missedId);
    expect(await waitingIds(ownerId)).toEqual([retypedCopy.id, missedId]);
  });

  it("offers each item the categories of the login it belongs to", async () => {
    await createCategory(testDb(), ownerId, { name: "Owner Only" });
    await createCategory(testDb(), secondId, { name: "Second Only" });
    await capture(ownerId, 1);
    await capture(secondId, 2);
    const [own, second] = (await takeDuePrompt(testDb(), ownerId, at(60), { manual: true }))!.items;
    expect(own.categories).toContain("Owner Only");
    expect(own.categories).not.toContain("Second Only");
    expect(second.categories).toContain("Second Only");
    expect(second.categories).not.toContain("Owner Only");
  });

  it("counts both logins in one batch of at most 20", async () => {
    // Hidden copies mustn't use up places: these are asked through the owner's payments.
    for (let i = 0; i < 8; i++) await captureShared(i, { merchantName: `Shop ${i}` });
    for (let i = 8; i < 24; i++) await capture(secondId, i, { merchantName: `Stall ${i}` });
    const prompt = await takeDuePrompt(testDb(), ownerId, at(60), { manual: true });
    expect(prompt?.title).toBe("20 payments to explain");
    expect(prompt?.items.map((i) => i.userId)).toEqual([...Array(8).fill(ownerId), ...Array(12).fill(secondId)]);
    expect(prompt?.items.at(-1)?.merchant).toBe("Stall 19");
  });

  it("follows the reviewer's schedule, not the second login's", async () => {
    await capture(secondId, 1);
    await updateExplainSettings(testDb(), secondId, { enabled: false, slotTimes: "09:00", retryMinutes: 180 });
    const nextDay = at(24 * 60);
    expect(await takeDuePrompt(testDb(), ownerId, nextDay)).toMatchObject({ title: "1 payment to explain" });
    expect(await takeDuePrompt(testDb(), ownerId, nextDay)).toBeNull();

    await updateExplainSettings(testDb(), ownerId, { enabled: false, slotTimes: "09:00", retryMinutes: 15 });
    await updateExplainSettings(testDb(), secondId, { enabled: true, slotTimes: "09:00", retryMinutes: 15 });
    expect(await takeDuePrompt(testDb(), ownerId, at(48 * 60))).toBeNull();
  });

  it("never shows or answers the owner's payments for the second login", async () => {
    const ownPayment = await capture(ownerId, 1);
    const sharedPayment = await captureShared(2);
    const secondPayment = await capture(secondId, 3);
    const copy = await copyOf(sharedPayment.id);
    expect(await waitingIds(secondId)).toEqual([copy.id, secondPayment.id]);
    for (const id of [ownPayment.id, sharedPayment.id]) {
      await expect(explainAsReviewer(testDb(), secondId, id, { categoryName: "Shopping" })).rejects.toThrow(NotFoundError);
      expect(await row(id)).toMatchObject({ categoryId: null, explainedAt: null });
    }
  });

  it("doesn't reach a login someone else reviews", async () => {
    const secondPayment = await capture(secondId, 1);
    const { id: strangerId } = await createReviewedUser(testDb(), { email: "third@example.com", reviewerEmail: "owner@example.com", displayName: "Third" });
    expect(await waitingIds(strangerId)).toEqual([]);
    await expect(explainAsReviewer(testDb(), strangerId, secondPayment.id, { categoryName: "Shopping" })).rejects.toThrow(NotFoundError);
  });
});

describe("answering", () => {
  it("asks a shared payment once and saves the answer in both logins", async () => {
    const t = await captureShared(1);
    expect(await waitingIds(ownerId)).toEqual([t.id]);
    const saved = await explainAsReviewer(testDb(), ownerId, t.id, { categoryName: "food & dining", reason: "Home Expense" });
    expect(saved).toMatchObject({ id: t.id, reason: "Home Expense" });

    const copy = await copyOf(t.id);
    for (const r of [await row(t.id), copy]) {
      expect(r).toMatchObject({ reason: "Home Expense", explainedAt: expect.any(Date), needsReview: false, reviewReason: null });
      expect(await categoryName(r.categoryId)).toBe("Food & Dining");
    }
    expect(copy.categoryId).toBe(await categoryId(secondId, "Food & Dining"));
    expect(await waitingIds(ownerId)).toEqual([]);
    expect(await listToExplain(testDb(), secondId, at(60))).toEqual([]);
    await expect(explainAsReviewer(testDb(), ownerId, t.id, { categoryName: "Shopping" })).rejects.toThrow(NotFoundError);
  });

  it("adds a category the second login lacks", async () => {
    await createCategory(testDb(), ownerId, { name: "Plants" });
    const t = await captureShared(1);
    await explainAsReviewer(testDb(), ownerId, t.id, { categoryName: "Plants" });
    expect((await copyOf(t.id)).categoryId).toBe(await categoryId(secondId, "Plants"));
  });

  it("answers the second login's own payment there only", async () => {
    const t = await capture(secondId, 1);
    await explainAsReviewer(testDb(), ownerId, t.id, { categoryName: "Shopping", reason: "Gift", remember: true });
    expect(await row(t.id)).toMatchObject({ userId: secondId, categoryId: await categoryId(secondId, "Shopping"), reason: "Gift" });
    expect(await rules()).toMatchObject([{ userId: secondId, matchValue: "CORNER SHOP" }]);
  });

  it("doesn't overwrite a copy already answered in the second login", async () => {
    const t = await captureShared(1);
    const { id: copyId } = await copyOf(t.id);
    await explainTransaction(testDb(), secondId, copyId, { categoryName: "Shopping", reason: "Theirs" });
    const answered = await row(copyId);
    // Nothing flows back: the owner is still asked.
    expect(await waitingIds(ownerId)).toEqual([t.id]);
    await explainAsReviewer(testDb(), ownerId, t.id, { categoryName: "Food & Dining", reason: "Mine", remember: true });
    expect(await row(copyId)).toEqual(answered);
    expect(await row(t.id)).toMatchObject({ reason: "Mine" });
    expect(await rules()).toMatchObject([{ userId: ownerId }]);
  });

  it("keeps the second login's answer when both arrive at the same moment", async () => {
    const t = await captureShared(1);
    const { id: copyId } = await copyOf(t.id);
    let answer!: Promise<unknown>;
    await testDb().transaction(async (tx) => {
      await tx.update(transactions).set({ reason: "Theirs", explainedAt: new Date() }).where(eq(transactions.id, copyId));
      answer = explainAsReviewer(testDb(), ownerId, t.id, { categoryName: "Food & Dining", reason: "Mine" });
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    await answer;
    expect(await row(copyId)).toMatchObject({ reason: "Theirs" });
    expect(await row(t.id)).toMatchObject({ reason: "Mine" });

    // The same for a payment only in the second login.
    const only = await capture(secondId, 2);
    let late!: Promise<unknown>;
    await testDb().transaction(async (tx) => {
      await tx.update(transactions).set({ reason: "Theirs", explainedAt: new Date() }).where(eq(transactions.id, only.id));
      late = explainAsReviewer(testDb(), ownerId, only.id, { categoryName: "Shopping", reason: "Mine" }).catch((err: unknown) => err);
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    expect(await late).toBeInstanceOf(NotFoundError);
    expect(await row(only.id)).toMatchObject({ reason: "Theirs" });
  });

  it("leaves a voided copy alone", async () => {
    const t = await captureShared(1);
    const { id: copyId } = await copyOf(t.id);
    await voidTransaction(testDb(), secondId, copyId, "not theirs");
    await explainAsReviewer(testDb(), ownerId, t.id, { categoryName: "Shopping" });
    expect(await row(copyId)).toMatchObject({ explainedAt: null, categoryId: null });
  });

  it("keeps the type the second login gave its copy", async () => {
    const t = await captureShared(1);
    const { id: copyId } = await copyOf(t.id);
    await correctTransaction(testDb(), secondId, copyId, { transactionType: "investment" });
    await explainAsReviewer(testDb(), ownerId, t.id, { categoryName: "Shopping", reason: "Gift" });
    expect(await row(copyId)).toMatchObject({ transactionType: "investment", categoryId: await categoryId(secondId, "Shopping"), reason: "Gift", explainedAt: expect.any(Date) });
    expect(await row(t.id)).toMatchObject({ transactionType: "purchase" });
  });

  it("remembers a shared payee in both logins", async () => {
    const t = await captureShared(1);
    await explainAsReviewer(testDb(), ownerId, t.id, { categoryName: "Shopping", reason: "Home Expense", remember: true });
    const saved = await rules();
    expect(saved.map((r) => r.userId).sort()).toEqual([ownerId, secondId].sort());
    for (const r of saved) expect(r).toMatchObject({ matchValue: "CORNER SHOP", reason: "Home Expense", categoryId: await categoryId(r.userId, "Shopping") });
  });

  it("saves an answer given on the transaction page in both logins", async () => {
    const t = await captureShared(1);
    const before = await copyOf(t.id);
    const shopping = await categoryId(ownerId, "Shopping");
    // Not an answer, so it stays in the owner's login.
    await correctTransaction(testDb(), ownerId, t.id, { categoryId: shopping, notes: "Mine" });
    expect(await copyOf(t.id)).toEqual(before);

    await correctTransaction(testDb(), ownerId, t.id, { categoryId: shopping, reason: "Gift", markExplained: true, amountPaise: 200_00, transactionType: "fee", merchantName: "Renamed" });
    expect(await row(t.id)).toMatchObject({ amount: "200.00", transactionType: "fee", reason: "Gift" });
    expect(await copyOf(t.id)).toEqual({
      ...before,
      categoryId: await categoryId(secondId, "Shopping"),
      categorySource: "user",
      reason: "Gift",
      explainedAt: expect.any(Date),
      needsReview: false,
      reviewReason: null,
      updatedAt: expect.any(Date),
    });
  });

  it("keeps the copy's own answer when the original is answered on the transaction page", async () => {
    const t = await captureShared(1);
    await explainTransaction(testDb(), secondId, (await copyOf(t.id)).id, { categoryName: "Shopping", reason: "Theirs" });
    const answered = await copyOf(t.id);
    await correctTransaction(testDb(), ownerId, t.id, { reason: "Mine", markExplained: true });
    expect(await copyOf(t.id)).toEqual(answered);
  });

  it("keeps the copy's category and review flag when the why comes without a category", async () => {
    const [first, second] = [await captureShared(1), await captureShared(2)];
    const shopping = await categoryId(secondId, "Shopping");
    await correctTransaction(testDb(), secondId, (await copyOf(first.id)).id, { categoryId: shopping });
    for (const t of [first, second]) await correctTransaction(testDb(), ownerId, t.id, { categoryId: null, reason: "Gift", markExplained: true });
    expect(await copyOf(first.id)).toMatchObject({ categoryId: shopping, reason: "Gift", needsReview: false });
    expect(await copyOf(second.id)).toMatchObject({ categoryId: null, reason: "Gift", needsReview: true, reviewReason: "uncategorized" });
  });

  it("reports a payee name too short for a rule on the payment being answered", async () => {
    const t = await captureShared(1, { merchantName: "X" });
    await expect(explainTransaction(testDb(), ownerId, t.id, { categoryName: "Shopping", remember: true })).rejects.toThrow(/at least 2/);
    for (const r of [await row(t.id), await copyOf(t.id)]) expect(r).toMatchObject({ explainedAt: null, categoryId: null });
  });

  it("saves the answer without a rule where the payee has no usable name", async () => {
    const noPayee = await captureShared(1, { merchantName: null });
    await explainAsReviewer(testDb(), ownerId, noPayee.id, { categoryName: "Shopping", remember: true });
    expect(await rules()).toEqual([]);

    // Renamed in the second login only, to something too short for a rule.
    const renamed = await captureShared(2);
    await correctTransaction(testDb(), secondId, (await copyOf(renamed.id)).id, { merchantName: "X" });
    await explainAsReviewer(testDb(), ownerId, renamed.id, { categoryName: "Shopping", remember: true });
    expect(await rules()).toMatchObject([{ userId: ownerId, matchValue: "CORNER SHOP" }]);
    for (const id of [noPayee.id, renamed.id]) expect(await copyOf(id)).toMatchObject({ explainedAt: expect.any(Date) });
  });

  it("saves nothing in either login when the answer is refused", async () => {
    const t = await captureShared(1);
    await expect(explainAsReviewer(testDb(), ownerId, t.id, { categoryName: "Nope" })).rejects.toThrow(/no category called/);
    for (const r of [await row(t.id), await copyOf(t.id)]) expect(r).toMatchObject({ explainedAt: null, categoryId: null });
  });
});
