import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attemptLogin } from "@/server/auth/login";
import { explainSettings, users } from "@/server/db/schema";
import { nameKey } from "@/server/env";
import { NotFoundError } from "@/server/errors";
import { createCategory, listCategories, updateCategory } from "@/server/finance/categories-service";
import { createTransaction, getTransaction, listTransactions } from "@/server/finance/transactions-service";
import { ownNamesFor } from "@/server/ingestion/ingest";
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
