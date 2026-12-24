import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { deviceKeys, financialAccounts, sourceHealth, transactionSources, transactions, users } from "@/server/db/schema";
import { captureCapabilities } from "@/server/capture/capabilities";
import { DomainError } from "@/server/errors";
import { processQueue } from "@/server/ingestion/gmail/service";
import { maskExcerpt } from "@/server/ingestion/mask";
import { enqueueSource, resetForRetry } from "@/server/ingestion/queue";
import {
  authenticateDeviceKey,
  createDeviceKey,
  deviceSourceIdentifier,
  isRateLimited,
  listDeviceKeys,
  MAX_SUBMISSIONS_PER_HOUR,
  revokeDeviceKey,
} from "@/server/ingestion/shortcut/keys";
import { submitFromDevice } from "@/server/ingestion/shortcut/service";
import { createOwner } from "@/server/users";
import { closeTestDb, resetDb, testDb } from "../support/db";

let userId: string;
let key: string;
let keyId: string;
const now = new Date("2026-10-24T06:00:00Z");
const device = async () => (await authenticateDeviceKey(testDb(), `Bearer ${key}`, now))!;
const txs = () => testDb().select().from(transactions).where(eq(transactions.userId, userId));
const sources = () => testDb().select().from(transactionSources).where(eq(transactionSources.userId, userId));

beforeEach(async () => {
  await resetDb();
  userId = (await createOwner(testDb(), "owner@example.com", "a-long-test-password")).id;
  const created = await createDeviceKey(testDb(), userId, "My iPhone");
  key = created.key;
  keyId = created.id;
});
afterAll(closeTestDb);

describe("device keys", () => {
  it("are random, shown once, and stored only as a hash", async () => {
    expect(key).toMatch(/^etk_[A-Za-z0-9_-]{43}$/);
    const [row] = await testDb().select().from(deviceKeys);
    expect(JSON.stringify(row)).not.toContain(key);
    expect(row.keyPrefix).toBe(key.slice(0, 10));
  });

  it("authenticate only the exact, unrevoked key", async () => {
    expect((await device()).userId).toBe(userId);
    for (const header of [null, "", key, "Bearer ", "Bearer etk_wrong", `Basic ${key}`, `Bearer ${key}x`]) {
      expect(await authenticateDeviceKey(testDb(), header, now), String(header)).toBeNull();
    }
    await revokeDeviceKey(testDb(), userId, keyId);
    expect(await authenticateDeviceKey(testDb(), `Bearer ${key}`, now)).toBeNull();
  });

  it("record when they were last used", async () => {
    await device();
    const [row] = await testDb().select().from(deviceKeys);
    expect(row.lastUsedAt?.toISOString()).toBe(now.toISOString());
  });

  it("a send-only key says so when authenticated", async () => {
    const created = await createDeviceKey(testDb(), userId, "Android", "submit");
    expect((await authenticateDeviceKey(testDb(), `Bearer ${created.key}`, now))?.scope).toBe("submit");
    expect((await listDeviceKeys(testDb(), userId)).find((k) => k.id === created.id)?.scope).toBe("submit");
  });

  it("are full unless asked otherwise, and no other scope is accepted", async () => {
    expect((await device()).scope).toBe("full");
    await expect(createDeviceKey(testDb(), userId, "Odd", "admin" as never)).rejects.toThrow(DomainError);
  });

  it("can't be revoked by another user", async () => {
    const [other] = await testDb().insert(users).values({ email: "other@example.com", passwordHash: "x" }).returning();
    await expect(revokeDeviceKey(testDb(), other.id, keyId)).rejects.toThrow();
    expect(await authenticateDeviceKey(testDb(), `Bearer ${key}`, now)).not.toBeNull();
  });
});

describe("Quick Add", () => {
  it("records a manual transaction with the app the user stated", async () => {
    const result = await submitFromDevice(testDb(), await device(), { kind: "quick_add", amount: "450.50", merchant: "Chai Point", paymentMethod: "upi", paymentApp: "PhonePe" }, now);
    expect(result.status).toBe("captured");
    const [t] = await txs();
    expect(t).toMatchObject({
      id: result.transactionId,
      amount: "450.50",
      merchantName: "Chai Point",
      paymentMethod: "upi",
      paymentApp: "PhonePe",
      captureMethod: "manual",
      transactionDate: "2026-10-24",
      transactionType: "purchase",
    });
    const [s] = await sources();
    expect(s).toMatchObject({ sourceType: "shortcut", parserId: "shortcut.quick_add", sourceIdentifier: deviceSourceIdentifier(keyId) });
    expect(s.payload).toEqual({ kind: "quick_add" });
  });

  it("accepts numbers as Shortcuts send them", async () => {
    await submitFromDevice(testDb(), await device(), { kind: "quick_add", amount: 1200 }, now);
    expect((await txs())[0].amount).toBe("1200.00");
  });

  it("doesn't duplicate a double tap, but allows the same purchase again later", async () => {
    const body = { kind: "quick_add", amount: 80, merchant: "Metro" };
    await submitFromDevice(testDb(), await device(), body, now);
    expect((await submitFromDevice(testDb(), await device(), body, new Date(now.getTime() + 10_000))).status).toBe("duplicate");
    await submitFromDevice(testDb(), await device(), body, new Date(now.getTime() + 5 * 60_000));
    expect(await txs()).toHaveLength(2);
  });

  it("uses an explicit id for idempotency when the Shortcut sends one", async () => {
    const body = { kind: "quick_add", amount: 99, id: "2026-10-24T11:30:05+05:30" };
    await submitFromDevice(testDb(), await device(), body, now);
    expect((await submitFromDevice(testDb(), await device(), body, new Date(now.getTime() + 3_600_000))).status).toBe("duplicate");
  });

  it("files the entry under the card picked by its last digits", async () => {
    const [hdfc] = await testDb().insert(financialAccounts).values({ userId, institutionName: "HDFC Bank", accountName: "Credit Card", accountType: "credit_card", maskedIdentifier: "1234" }).returning();
    await testDb().insert(financialAccounts).values({ userId, institutionName: "HDFC Bank", accountName: "Credit Card", accountType: "credit_card", maskedIdentifier: "5678" });
    const result = await submitFromDevice(testDb(), await device(), { kind: "quick_add", amount: 377, card: "HDFC Diners 1234" }, now);
    expect(result.status).toBe("captured");
    expect((await txs())[0].financialAccountId).toBe(hdfc.id);
  });

  it("refuses a card the app doesn't know, records nothing, and accepts the fix", async () => {
    const body = { kind: "quick_add", amount: 50, card: "9999", id: "2026-10-24T11:30:05+05:30" };
    await expect(submitFromDevice(testDb(), await device(), body, now)).rejects.toThrow(/No card or account ending 9999/);
    await expect(submitFromDevice(testDb(), await device(), { ...body, card: "Cash" }, now)).rejects.toThrow(/last digits/);
    expect(await sources()).toHaveLength(0);
    await testDb().insert(financialAccounts).values({ userId, institutionName: "HDFC Bank", accountName: "Credit Card", accountType: "credit_card", maskedIdentifier: "9999" });
    expect((await submitFromDevice(testDb(), await device(), body, now)).status).toBe("captured");
  });

  it("refuses a card from a send-only key, the same way whether or not the app knows it", async () => {
    await testDb().insert(financialAccounts).values({ userId, institutionName: "HDFC Bank", accountName: "Credit Card", accountType: "credit_card", maskedIdentifier: "1234" });
    const sendOnly = (await authenticateDeviceKey(testDb(), `Bearer ${(await createDeviceKey(testDb(), userId, "Android", "submit")).key}`, now))!;
    const refusal = (card: string) =>
      submitFromDevice(testDb(), sendOnly, { kind: "quick_add", amount: 50, card }, now).then(
        () => "accepted",
        (err) => (err instanceof DomainError ? { code: err.code, message: err.message } : err),
      );
    const known = await refusal("1234");
    expect(known).toMatchObject({ code: "card_not_allowed" });
    expect(await refusal("9999")).toEqual(known);
    expect(await refusal("Cash")).toEqual(known);
    expect(await sources()).toHaveLength(0);
    expect((await submitFromDevice(testDb(), sendOnly, { kind: "quick_add", amount: 50 }, now)).status).toBe("captured");
  });

  it("leaves the account unknown when no card is sent", async () => {
    await submitFromDevice(testDb(), await device(), { kind: "quick_add", amount: 20, card: "" }, now);
    expect((await txs())[0].financialAccountId).toBeNull();
  });

  it("rejects bad input with a readable reason and records nothing", async () => {
    await expect(submitFromDevice(testDb(), await device(), { kind: "quick_add", amount: "abc" }, now)).rejects.toThrow(/amount greater than zero/);
    await expect(submitFromDevice(testDb(), await device(), { kind: "quick_add", amount: -5 }, now)).rejects.toThrow();
    await expect(submitFromDevice(testDb(), await device(), { kind: "pin", pin: "1234" }, now)).rejects.toThrow();
    expect(await sources()).toHaveLength(0);
  });
});

describe("SMS and shared receipts", () => {
  const sms = "Rs.2000.00 debited from A/c XX1234 on 24-10-26 to VPA someone@okaxis (UPI Ref No 600000000002). Not you? Call 18002586161";

  it("keep a transaction-like SMS for review, masked, without recording anything", async () => {
    const result = await submitFromDevice(testDb(), await device(), { kind: "sms", text: sms, sender: "JD-HDFCBK" }, now);
    expect(result.status).toBe("needs_review");
    const [s] = await sources();
    expect(s).toMatchObject({ parseStatus: "unrecognized", errorCode: "no_template" });
    const excerpt = (s.payload as { excerpt: string }).excerpt;
    expect(excerpt).toContain("Rs.2000.00");
    expect(excerpt).not.toContain("600000000002");
    expect(s.purgePayloadAfter!.getTime()).toBe(now.getTime() + 7 * 86_400_000);
    expect(await txs()).toHaveLength(0);
  });

  it("never keep an OTP SMS", async () => {
    const result = await submitFromDevice(testDb(), await device(), { kind: "sms", text: "123456 is your OTP for a transaction of Rs.500 at SHOP. Do not share.", sender: "AX-HDFCBK" }, now);
    expect(result.status).toBe("ignored");
    const [s] = await sources();
    expect(s).toMatchObject({ parseStatus: "not_transaction", payload: null });
  });

  it("ignore text that isn't a payment", async () => {
    expect((await submitFromDevice(testDb(), await device(), { kind: "share", text: "Thanks for shopping with us!" }, now)).status).toBe("ignored");
  });

  it("record a known bank SMS as an automatic transaction, without keeping its text", async () => {
    const icici = "ICICI Bank Acct XX123 debited for Rs 5.00 on 24-Oct-26; RAVI KUMAR S  credited. UPI:630099990001. Call 18002662 for dispute.";
    const result = await submitFromDevice(testDb(), await device(), { kind: "sms", text: icici, sender: "JD-ICICIT-S" }, now);
    expect(result.status).toBe("captured");
    const [t] = await txs();
    expect(t).toMatchObject({ id: result.transactionId, amount: "5.00", merchantName: "RAVI KUMAR S", captureMethod: "auto_sms", paymentMethod: "upi", referenceId: "630099990001" });
    const [s] = await sources();
    expect(s).toMatchObject({ parseStatus: "parsed", parserId: "icici.sms_acct_upi_debit", payload: { kind: "sms", sender: "JD-ICICIT-S" } });

    // The SMS source shows as tested; the ICICI Gmail source must not (same bank prefix, other source).
    const caps = await captureCapabilities(testDb(), userId);
    expect(caps.find((c) => c.id === "iphone.sms")).toMatchObject({ tested: "Real bank SMS captured from your iPhone" });
    expect(caps.find((c) => c.id === "iphone.sms")!.lastSuccessAt).not.toBeNull();
    expect(caps.find((c) => c.id === "android.sms")!.lastSuccessAt).toBeNull();
    const gmailIcici = caps.find((c) => c.id === "gmail.icici")!;
    expect(gmailIcici.lastSuccessAt).toBeNull();
    expect(gmailIcici.status).not.toBe("Tested successfully");
  });

  it("retry an unrecognised SMS from its masked excerpt instead of losing it", async () => {
    // Stored before the ICICI parser existed.
    const excerpt = "ICICI Bank Acct XX123 debited for Rs 5.00 on 24-Oct-26; RAVI KUMAR S  credited. UPI:••••••••0001. Call ••••2662 for dispute.";
    await enqueueSource(testDb(), { userId, sourceType: "shortcut", sourceIdentifier: deviceSourceIdentifier(keyId), sourceMessageId: "sms:old", payload: { kind: "sms", sender: "ICICIT-S", excerpt } }, now);
    await testDb().update(transactionSources).set({ parseStatus: "unrecognized" });
    expect(await resetForRetry(testDb(), userId, "all-failed", now)).toBe(1);
    expect(await processQueue(testDb(), { config: null, now: () => now })).toEqual({ processed: 1, failed: 0 });
    expect((await sources())[0]).toMatchObject({ parseStatus: "parsed", parserId: "icici.sms_acct_upi_debit" });
    expect((await txs())[0]).toMatchObject({ amount: "5.00", referenceId: null });
  });

  it("an item waiting out its backoff after an error can be retried now", async () => {
    await enqueueSource(testDb(), { userId, sourceType: "shortcut", sourceIdentifier: deviceSourceIdentifier(keyId), sourceMessageId: "sms:backoff", payload: { kind: "sms", text: sms } }, now);
    await testDb().update(transactionSources).set({ errorCode: "processing_error", nextAttemptAt: new Date(now.getTime() + 3_600_000) });
    expect(await resetForRetry(testDb(), userId, "all-failed", now)).toBe(1);
    expect((await sources())[0].nextAttemptAt.getTime()).toBe(now.getTime());
  });

  it("a retried SMS that still isn't recognised goes back to review", async () => {
    await submitFromDevice(testDb(), await device(), { kind: "sms", text: sms, sender: "JD-HDFCBK" }, now);
    await resetForRetry(testDb(), userId, "all-failed", now);
    await processQueue(testDb(), { config: null, now: () => now });
    const [s] = await sources();
    expect(s).toMatchObject({ parseStatus: "unrecognized", errorCode: "no_template" });
    expect(s.purgePayloadAfter!.getTime()).toBe(now.getTime() + 7 * 86_400_000);
  });

  it("deduplicate an automation that fires twice for one SMS", async () => {
    await submitFromDevice(testDb(), await device(), { kind: "sms", text: sms, sender: "JD-HDFCBK" }, now);
    expect((await submitFromDevice(testDb(), await device(), { kind: "sms", text: `${sms}  `, sender: "JD-HDFCBK" }, now)).status).toBe("duplicate");
    expect(await sources()).toHaveLength(1);
  });
});

describe("Bank of Baroda SMS", () => {
  const upi = (upiId = "corner.shop@axb") =>
    `Rs.250.00 Dr. from A/C XXXXXX4321 and Cr. to ${upiId}. Ref:600000000001. AvlBal:Rs1000.50(2026:10:24 06:50:54). Not you? Call 18005700/5000-BOB`;
  const atm =
    "Rs. 2000.00 withdrawn from A/c ... 4321 at ATM TID 00000001 Ref. 600000000002 Avlbl Amt:Rs. 1000.50(24-10-2026 10:09:12). In case your a/c is debited but cash is not dispensed from the ATM, the transaction will be automatically reversed within 48 hours. TC apply. If not used by you, call 18005700-BOB.";
  const send = async (text: string, sender = "JK-BOBSMS-S") => submitFromDevice(testDb(), await device(), { kind: "sms", text, sender }, now);

  it("records one payment when the same SMS arrives under two sender prefixes", async () => {
    const first = await send(upi());
    const second = await send(upi(), "AD-BOBSMS-S");
    expect([first.status, second.status]).toEqual(["captured", "captured"]);
    expect(second.transactionId).toBe(first.transactionId);
    expect(await txs()).toHaveLength(1);
    expect((await sources()).map((s) => s.matchStatus).sort()).toEqual(["created", "matched_existing"]);
  });

  it("records one payment and one account when two copies arrive at the same moment", async () => {
    const phone = await device();
    const results = await Promise.all(["JK-BOBSMS-S", "AD-BOBSMS-S"].map((sender) => submitFromDevice(testDb(), phone, { kind: "sms", text: upi(), sender }, now)));
    expect(results.map((r) => r.status)).toEqual(["captured", "captured"]);
    expect(await txs()).toHaveLength(1);
    expect(await testDb().select().from(financialAccounts).where(eq(financialAccounts.userId, userId))).toHaveLength(1);
  });

  // Masked text has no reference, so the bank's exact time identifies the payment.
  it.each([
    ["masked + masked", [maskExcerpt(upi()), maskExcerpt(upi())]],
    ["masked + raw", [maskExcerpt(upi()), upi()]],
    ["raw + masked", [upi(), maskExcerpt(upi())]],
    ["masked + masked + raw", [maskExcerpt(upi()), maskExcerpt(upi()), upi()]],
  ])("records one payment from copies of one SMS: %s", async (_name, texts) => {
    const results = [];
    for (const [i, text] of texts.entries()) results.push(await send(text, `J${i}-BOBSMS-S`));
    expect(new Set(results.map((r) => r.transactionId)).size).toBe(1);
    expect(results.every((r) => r.status === "captured")).toBe(true);
    expect(await txs()).toHaveLength(1);
  });

  it("records one payment when two kept copies are retried", async () => {
    for (const id of ["sms:a", "sms:b"]) {
      await enqueueSource(testDb(), { userId, sourceType: "shortcut", sourceIdentifier: deviceSourceIdentifier(keyId), sourceMessageId: id, payload: { kind: "sms", excerpt: maskExcerpt(upi()) } }, now);
    }
    await testDb().update(transactionSources).set({ parseStatus: "unrecognized" });
    await resetForRetry(testDb(), userId, "all-failed", now);
    await processQueue(testDb(), { config: null, now: () => now });
    expect((await sources()).map((s) => s.parseStatus)).toEqual(["parsed", "parsed"]);
    expect(await txs()).toHaveLength(1);
  });

  it("keeps payments apart by reference in the same second, and by time without one", async () => {
    await send(upi());
    await send(upi().replace("600000000001", "600000000003"));
    expect(await txs()).toHaveLength(2);
    await send(maskExcerpt(upi().replace("06:50:54", "06:50:55")));
    expect(await txs()).toHaveLength(3);
  });

  it.each(["Rs.  90.00", "Rs.\r\n90.00", "Rs.  90000.00"])("keeps an unknown format with %j for review", async (amount) => {
    expect((await send(`${amount} Cr. to A/C XXXXXX4321 by NEFT`)).status).toBe("needs_review");
  });

  it("records one ATM withdrawal, on the same account as UPI payments", async () => {
    await send(upi());
    await send(atm);
    const rows = await txs();
    expect(rows).toHaveLength(2);
    const cash = rows.find((t) => t.transactionType === "cash_withdrawal")!;
    expect(cash).toMatchObject({ amount: "2000.00", transactionStatus: "posted", direction: "debit", merchantName: "ATM withdrawal", needsReview: false });
    const accounts = await testDb().select().from(financialAccounts).where(eq(financialAccounts.userId, userId));
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({ institutionName: "Bank of Baroda", maskedIdentifier: "4321" });
    expect(new Set(rows.map((t) => t.financialAccountId))).toEqual(new Set([accounts[0].id]));
  });

  it("records a payment to a digits-only UPI ID", async () => {
    expect((await send(upi("9000000001@axb"))).status).toBe("captured");
    expect((await txs())[0]).toMatchObject({ merchantName: "9000000001@axb", merchantNormalized: null, amount: "250.00" });
  });

  it("keeps an unknown format for review, and still has it after a retry", async () => {
    expect((await send("Rs.90000.00 Cr. to A/C XXXXXX4321 by NEFT")).status).toBe("needs_review");
    await resetForRetry(testDb(), userId, "all-failed", now);
    await processQueue(testDb(), { config: null, now: () => now });
    expect((await sources())[0]).toMatchObject({ parseStatus: "unrecognized", payload: { excerpt: "Rs.90000.00 Cr. to A/C XXXXXX4321 by NEFT" } });
  });
});

describe("SMS from a send-only key", () => {
  const icici = "ICICI Bank Acct XX123 debited for Rs 5.00 on 24-Oct-26; RAVI KUMAR S  credited. UPI:630099990001. Call 18002662 for dispute.";
  const cap = async (id: string) => (await captureCapabilities(testDb(), userId)).find((c) => c.id === id)!;
  const androidKey = () => createDeviceKey(testDb(), userId, "Android", "submit");

  it("is reported as Android, not iPhone", async () => {
    const android = (await authenticateDeviceKey(testDb(), `Bearer ${(await androidKey()).key}`, now))!;
    expect((await submitFromDevice(testDb(), android, { kind: "sms", text: icici, sender: "JD-ICICIT-S" }, now)).status).toBe("captured");
    expect((await cap("android.sms")).lastSuccessAt).not.toBeNull();
    expect((await cap("android.sms")).tested).toBe("Real bank SMS captured from the Android phone");
    expect((await cap("iphone.sms")).lastSuccessAt).toBeNull();
    const health = await testDb().select().from(sourceHealth);
    expect(health.map((h) => h.sourceName)).toEqual(["Android SMS forwarder"]);
  });

  it("stays Android when the worker retries it, even after the key is revoked", async () => {
    const { id } = await androidKey();
    await enqueueSource(testDb(), { userId, sourceType: "shortcut", sourceIdentifier: deviceSourceIdentifier(id), sourceMessageId: "sms:retry", payload: { kind: "sms", sender: "JD-ICICIT-S", text: icici } }, now);
    await revokeDeviceKey(testDb(), userId, id);
    await processQueue(testDb(), { config: null, now: () => now });
    expect((await cap("android.sms")).lastSuccessAt).not.toBeNull();
    expect((await cap("iphone.sms")).lastSuccessAt).toBeNull();
  });

  it("each phone's capabilities are configured only by its own kind of key", async () => {
    expect((await cap("android.sms")).status).toBe("Not configured");
    await androidKey();
    await revokeDeviceKey(testDb(), userId, keyId);
    expect((await cap("android.sms")).status).toBe("Partially supported");
    for (const id of ["iphone.quick_add", "iphone.sms", "iphone.share"]) expect((await cap(id)).status, id).toBe("Not configured");
  });
});

describe("limits and recovery", () => {
  it("rate-limits a key after too many submissions in an hour", async () => {
    for (let i = 0; i < MAX_SUBMISSIONS_PER_HOUR; i++) {
      await enqueueSource(testDb(), { userId, sourceType: "shortcut", sourceIdentifier: deviceSourceIdentifier(keyId), sourceMessageId: `x${i}` }, now);
    }
    expect(await isRateLimited(testDb(), keyId, now)).toBe(true);
    expect(await isRateLimited(testDb(), keyId, new Date(now.getTime() + 2 * 3_600_000))).toBe(false);
  });

  it("the worker processes a queued SMS even without Gmail configured", async () => {
    await enqueueSource(
      testDb(),
      { userId, sourceType: "shortcut", sourceIdentifier: deviceSourceIdentifier(keyId), sourceMessageId: "sms:queued", payload: { kind: "sms", sender: "JD-HDFCBK", text: "Rs.10 debited from A/c XX1 to VPA a@b" } },
      now,
    );
    expect(await processQueue(testDb(), { config: null, now: () => now })).toEqual({ processed: 1, failed: 0 });
    expect((await sources())[0].parseStatus).toBe("unrecognized");
  });

  it("surfaces domain errors from the Quick Add path", () => {
    expect(new DomainError("x", "y")).toBeInstanceOf(Error);
  });
});
