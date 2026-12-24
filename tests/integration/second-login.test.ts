import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attemptLogin } from "@/server/auth/login";
import { explainSettings, users } from "@/server/db/schema";
import { nameKey } from "@/server/env";
import { NotFoundError } from "@/server/errors";
import { createCategory, listCategories, updateCategory } from "@/server/finance/categories-service";
import { createTransaction, getTransaction, listTransactions } from "@/server/finance/transactions-service";
import { ingestEvent, ownNamesFor, type CapturedEvent } from "@/server/ingestion/ingest";
import { createOwner, createReviewedUser } from "@/server/users";
import { closeTestDb, resetDb, testDb } from "../support/db";

const PASSWORD = "a-long-test-password";
let ownerId: string;

const addSecond = (overrides: Partial<{ email: string; reviewerEmail: string; displayName: string }> = {}) =>
  createReviewedUser(testDb(), { email: "second@example.com", reviewerEmail: "owner@example.com", displayName: "Dad", ...overrides });

beforeEach(async () => {
  await resetDb();
  ownerId = (await createOwner(testDb(), "owner@example.com", PASSWORD)).id;
});
afterEach(() => vi.unstubAllEnvs());
afterAll(closeTestDb);

describe("second login", () => {
  it("copies the reviewer's password and active categories, and starts asking from now", async () => {
    const farm = await createCategory(testDb(), ownerId, { name: "Farm" });
    await createCategory(testDb(), ownerId, { name: "Seeds", parentCategoryId: farm.id });
    const off = await createCategory(testDb(), ownerId, { name: "Old" });
    await updateCategory(testDb(), ownerId, off.id, { isActive: false });

    const second = await addSecond({ email: " Second@Example.com " });
    expect(second.email).toBe("second@example.com");

    const login = await attemptLogin(testDb(), { email: "second@example.com", password: PASSWORD, ip: "198.51.100.1", userAgent: null });
    expect(login.ok).toBe(true);

    const [row] = await testDb().select().from(users).where(eq(users.id, second.id));
    expect(row).toMatchObject({ reviewerId: ownerId, displayName: "Dad" });

    const copied = await listCategories(testDb(), second.id);
    expect(copied.map((c) => c.name)).not.toContain("Old");
    const parent = copied.find((c) => c.name === "Farm")!;
    expect(copied.find((c) => c.name === "Seeds")?.parentCategoryId).toBe(parent.id);
    const keys = (rows: typeof copied) => rows.map((c) => c.systemKey).filter(Boolean).sort();
    expect(keys(copied)).toEqual(keys(await listCategories(testDb(), ownerId)));

    const [settings] = await testDb().select().from(explainSettings).where(eq(explainSettings.userId, second.id));
    expect(Date.now() - settings.askFrom.getTime()).toBeLessThan(60_000);
  });

  it("refuses a duplicate email, an unknown reviewer, a blank name, and a reviewer who is reviewed themselves", async () => {
    await addSecond();
    await expect(addSecond()).rejects.toThrow(/already exists/);
    await expect(addSecond({ email: "OWNER@example.com" })).rejects.toThrow(/already exists/);
    await expect(addSecond({ email: "third@example.com", reviewerEmail: "nobody@example.com" })).rejects.toThrow(/No user/);
    await expect(addSecond({ email: "third@example.com", displayName: "  " })).rejects.toThrow(/name/);
    await expect(addSecond({ email: "third@example.com", reviewerEmail: "second@example.com" })).rejects.toThrow(/reviewed/);
    expect(await testDb().select().from(users)).toHaveLength(2);
  });

  it("applies OWN_ACCOUNT_NAMES only to a login without a reviewer", async () => {
    vi.stubEnv("OWN_ACCOUNT_NAMES", "ARUN K S");
    const second = await addSecond();
    expect(await ownNamesFor(testDb(), ownerId)).toEqual([nameKey("ARUN K S")]);
    expect(await ownNamesFor(testDb(), second.id)).toEqual([]);
  });

  const event: CapturedEvent = {
    institutionKey: "examplebank",
    institutionName: "Example Bank",
    accountType: "bank_account",
    accountLast: "4321",
    transactionDate: "2026-12-20",
    sourceTimestamp: null,
    merchant: "Arun K S",
    description: "Payment to Arun K S",
    amountPaise: 100_00,
    currency: "INR",
    direction: "debit",
    transactionType: "purchase",
    status: "posted",
    paymentMethod: "upi",
    referenceId: "TESTREF1",
    uncertain: [],
  };
  const ingest = (userId: string, e: CapturedEvent, deduplicationKey: string) =>
    ingestEvent(testDb(), userId, e, { captureMethod: "auto_sms", deduplicationKey });

  it("retypes a captured payment to an own name for the owner, not for the second login", async () => {
    vi.stubEnv("OWN_ACCOUNT_NAMES", "ARUN K S");
    const second = await addSecond();
    const typeFor = async (userId: string) => (await getTransaction(testDb(), userId, (await ingest(userId, event, "sms:1")).transactionId)).transaction.transactionType;
    expect(await typeFor(ownerId)).toBe("internal_transfer");
    expect(await typeFor(second.id)).toBe("purchase");
  });

  it("records both sides of a payment between two accounts of one login, each once", async () => {
    const credit: CapturedEvent = { ...event, accountLast: "8765", direction: "credit", transactionType: "income" };
    const debitResult = await ingest(ownerId, event, "sms:1");
    const creditResult = await ingest(ownerId, credit, "sms:2");
    expect(creditResult.matchStatus).toBe("created");
    expect(creditResult.transactionId).not.toBe(debitResult.transactionId);
    expect(await ingest(ownerId, event, "sms:3")).toEqual({ transactionId: debitResult.transactionId, matchStatus: "matched_existing" });
    expect(await ingest(ownerId, credit, "sms:4")).toEqual({ transactionId: creditResult.transactionId, matchStatus: "matched_existing" });
  });

  it("doesn't merge card emails by time: some print only the minute", async () => {
    const email = { ...event, referenceId: null, sourceTimestamp: new Date("2026-12-20T06:30:00Z") };
    for (const deduplicationKey of ["gmail:1", "gmail:2"]) {
      const { matchStatus } = await ingestEvent(testDb(), ownerId, email, { captureMethod: "auto_email", deduplicationKey });
      expect(matchStatus).toBe("created");
    }
  });

  it("keeps the logins' transactions apart", async () => {
    const second = await addSecond();
    const add = (userId: string, merchantName: string) =>
      createTransaction(
        testDb(),
        userId,
        { transactionDate: "2026-12-20", amountPaise: 100_00, direction: "debit", transactionType: "purchase", merchantName },
        { captureMethod: "manual" },
      );
    const mine = (await add(ownerId, "MINE")).transaction;
    const theirs = (await add(second.id, "THEIRS")).transaction;

    const ids = async (userId: string) => (await listTransactions(testDb(), userId, {})).items.map((r) => r.id);
    expect(await ids(ownerId)).toEqual([mine.id]);
    expect(await ids(second.id)).toEqual([theirs.id]);
    await expect(getTransaction(testDb(), second.id, mine.id)).rejects.toThrow(NotFoundError);
  });
});
