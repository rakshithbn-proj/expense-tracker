import { describe, expect, it } from "vitest";
import { nameKey } from "@/server/env";
import { looksLikeTransaction } from "@/server/ingestion/email/parse-helpers";
import { asOwnTransfer } from "@/server/ingestion/ingest";
import { maskExcerpt } from "@/server/ingestion/mask";
import { parseSms } from "@/server/ingestion/sms/parsers";

const received = new Date("2026-10-26T11:19:00Z");
// The first real ICICI SMS format, with the payee, account digits and reference replaced.
const icici =
  "ICICI Bank Acct XX123 debited for Rs 5.00 on 26-Oct-26; RAVI KUMAR S  credited. UPI:630099990001. Call 18002662 for dispute. SMS BLOCK 123 to 9215676766.";

describe("bank SMS parsers", () => {
  it("reads an ICICI bank-account UPI debit", () => {
    const r = parseSms(icici, received);
    expect(r?.kind).toBe("transaction");
    if (r?.kind !== "transaction") return;
    expect(r.alert).toMatchObject({
      parserId: "icici.sms_acct_upi_debit",
      institutionKey: "icici",
      accountType: "bank_account",
      accountLast: "123",
      amountPaise: 500,
      direction: "debit",
      merchant: "RAVI KUMAR S",
      transactionDate: "2026-10-26",
      paymentMethod: "upi",
      referenceId: "630099990001",
      uncertain: [],
    });
  });

  it("reads the masked excerpt kept for review, without the lost reference", () => {
    const r = parseSms(maskExcerpt(icici), received);
    expect(r?.kind === "transaction" && r.alert).toMatchObject({ amountPaise: 500, accountLast: "123", referenceId: null });
  });

  // ICICI bank-account debit with an "Info" channel and no payee (digits and balance replaced).
  const iciciNeft =
    "ICICI Bank Acc XX123 debited Rs. 32,000.00 on 07-Nov-26 InfoBIL*NEFT*IN12.Avl Bal Rs. 60,000.92.To dispute call 18002662 or SMS BLOCK 123 to 9215676766";

  it("reads an ICICI bank-account NEFT debit, from the SMS and from its masked excerpt", () => {
    for (const text of [iciciNeft, maskExcerpt(iciciNeft)]) {
      const r = parseSms(text, new Date("2026-11-07T01:48:00Z"));
      expect(r?.kind === "transaction" && r.alert).toMatchObject({
        parserId: "icici.sms_acc_info_debit",
        institutionKey: "icici",
        accountType: "bank_account",
        accountLast: "123",
        amountPaise: 32_000_00,
        direction: "debit",
        merchant: null,
        transactionDate: "2026-11-07",
        paymentMethod: "net_banking",
        uncertain: [],
      });
    }
  });

  // ICICI savings-account UPI debit, worded differently since December 2026 (payee, digits and reference invented).
  const iciciSavings =
    "ICICI Bank Savings Account XX123 is debited for Rs 100.00 on 24-Dec-26 at 11:17:26 for payment to RAVI KUMAR S  from UPI App. UPI Ref. No.: 630099990002. Call 18002662 for dispute.";
  const savingsReceived = new Date("2026-12-24T05:48:00Z");

  it("reads an ICICI savings-account UPI debit, from the SMS and from its masked excerpt", () => {
    for (const [text, referenceId] of [[iciciSavings, "630099990002"], [maskExcerpt(iciciSavings), null]] as const) {
      const r = parseSms(text, savingsReceived);
      expect(r?.kind === "transaction" && r.alert).toMatchObject({
        parserId: "icici.sms_savings_upi_debit",
        institutionKey: "icici",
        accountType: "bank_account",
        accountLast: "123",
        amountPaise: 100_00,
        direction: "debit",
        transactionType: "purchase",
        merchant: "RAVI KUMAR S",
        transactionDate: "2026-12-24",
        sourceTimestamp: new Date("2026-12-24T11:17:26+05:30"),
        paymentMethod: "upi",
        referenceId,
        uncertain: [],
      });
    }
  });

  // ICICI UPI AutoPay debit (amount, digits and reference invented).
  const iciciAutopay =
    "Rs 199.00 successfully debited from ICICI Bank XX123 on 20-Dec-26 towards APPLE MEDIA SER via UPI AutoPay mandate . RRN: 630099990003";
  const autopayReceived = new Date("2026-12-20T05:48:00Z");

  it("reads an ICICI UPI AutoPay debit, from the SMS and from its masked excerpt", () => {
    for (const [text, referenceId] of [[iciciAutopay, "630099990003"], [maskExcerpt(iciciAutopay), null]] as const) {
      const r = parseSms(text, autopayReceived);
      expect(r?.kind === "transaction" && r.alert).toMatchObject({
        parserId: "icici.sms_autopay_debit",
        institutionKey: "icici",
        accountType: "bank_account",
        accountLast: "123",
        amountPaise: 199_00,
        direction: "debit",
        transactionType: "purchase",
        merchant: "APPLE MEDIA SER",
        transactionDate: "2026-12-20",
        paymentMethod: "upi",
        referenceId,
        uncertain: [],
      });
    }
  });

  it("keeps an AutoPay SMS for review if it failed, is only due, or has an impossible date", () => {
    expect(parseSms(iciciAutopay.replace("20-Dec-26", "31-Feb-26"), autopayReceived)?.kind).toBe("unrecognized");
    const due =
      "Payment of INR 99.00 towards Merchant Youtube to be debited from ICICI Bank Credit Card 1234, as per Standing Instruction AbCdEf1234, is due by 23/12/2026.";
    for (const text of [`Failed: ${iciciAutopay}`, iciciAutopay.replace("successfully debited", "could not be debited"), due]) {
      expect(parseSms(text, autopayReceived), text).toBeNull();
      expect(looksLikeTransaction(text, "JD-ICICIT-S"), text).toBe(true);
    }
  });

  it("keeps an ICICI savings-account SMS for review if its date is impossible or its wording changed", () => {
    expect(parseSms(iciciSavings.replace("24-Dec-26", "31-Feb-26"), savingsReceived)?.kind).toBe("unrecognized");
    for (const text of [`Failed: ${iciciSavings}`, iciciSavings.replace("is debited", "will be debited"), iciciSavings.replace("is debited", "is credited")]) {
      expect(parseSms(text, savingsReceived), text).toBeNull();
      expect(looksLikeTransaction(text, "JD-ICICIT-S"), text).toBe(true);
    }
  });

  it("doesn't read a future autopay notice as a payment", () => {
    expect(
      parseSms("ICICI Bank SAVINGS Account XX123 will be debited for Rs 75.00 on 14-Nov-26 towards Autopay for APPLE MEDIA SER, Create Mandate", received),
    ).toBeNull();
  });

  // The first real SBI SMS format, with the payee, account digits and balance replaced.
  const sbi = "Your A/C XXXXX123456 Debited INR 16,800.00 on 10/11/26 -Transferred to Mr. ARUN K S. Avl Balance INR 70,000.95-SBI";

  it("reads an SBI bank-account transfer debit", () => {
    const r = parseSms(sbi, new Date("2026-11-10T02:27:00Z"));
    expect(r?.kind === "transaction" && r.alert).toMatchObject({
      parserId: "sbi.sms_acct_transfer_debit",
      institutionKey: "sbi",
      institutionName: "State Bank of India",
      accountType: "bank_account",
      accountLast: "3456",
      amountPaise: 16_800_00,
      direction: "debit",
      transactionType: "purchase",
      merchant: "ARUN K S",
      transactionDate: "2026-11-10",
      paymentMethod: "unknown",
      uncertain: [],
    });
  });

  it("reads the SBI SMS from its masked excerpt too (Retry)", () => {
    const masked = maskExcerpt(sbi);
    expect(masked).toContain("XXXXX••3456");
    expect(parseSms(masked, new Date("2026-11-10T02:27:00Z"))).toMatchObject({ kind: "transaction", alert: { accountLast: "3456", amountPaise: 16_800_00, merchant: "ARUN K S" } });
  });

  it("treats a payment to or from the user's own name as an own-account transfer", () => {
    const own = [nameKey("ARUNK S"), nameKey("Arun Kumar")];
    expect(nameKey("Mr. ARUN K S.")).toBe("ARUNKS");
    expect(nameKey("MRUTHULA")).toBe("MRUTHULA"); // a name starting with "Mr" keeps it
    expect(asOwnTransfer({ merchant: "ARUN K S", transactionType: "purchase" }, own).transactionType).toBe("internal_transfer");
    expect(asOwnTransfer({ merchant: "arun kumar", transactionType: "income" }, own).transactionType).toBe("internal_transfer");
    expect(asOwnTransfer({ merchant: "RAVI KUMAR S", transactionType: "purchase" }, own).transactionType).toBe("purchase");
    expect(asOwnTransfer({ merchant: "ARUN K S", transactionType: "refund" }, own).transactionType).toBe("refund");
    expect(asOwnTransfer({ merchant: "ARUN K S", transactionType: "purchase" }, []).transactionType).toBe("purchase");
  });

  // Bank of Baroda (payee, digits, references and balances invented).
  const bobUpi =
    "Rs.250.00 Dr. from A/C XXXXXX4321 and Cr. to corner.shop@axb. Ref:600000000001. AvlBal:Rs1000.50(2026:12:20 06:50:54). Not you? Call 18005700/5000-BOB";
  const bobAtm =
    "Rs. 2000.00 withdrawn from A/c ... 4321 at ATM TID 00000001 Ref. 600000000002 Avlbl Amt:Rs. 1000.50(08-09-2026 14:09:12). In case your a/c is debited but cash is not dispensed from the ATM, the transaction will be automatically reversed within 48 hours. TC apply. If not used by you, call 18005700-BOB.";
  const bobReceived = new Date("2026-12-20T01:21:00Z");
  const bobAlert = (text: string, receivedAt = bobReceived) => {
    const r = parseSms(text, receivedAt);
    if (r?.kind !== "transaction") throw new Error(`not read: ${JSON.stringify(r)}`);
    return r.alert;
  };
  const bob = { institutionKey: "bankofbaroda", institutionName: "Bank of Baroda", accountType: "bank_account", accountLast: "4321", direction: "debit", status: "posted" };

  it("reads a Bank of Baroda UPI debit", () => {
    const alert = bobAlert(bobUpi);
    expect(alert).toMatchObject({
      ...bob,
      parserId: "bob.sms_upi_debit",
      amountPaise: 250_00,
      transactionType: "purchase",
      merchant: "corner.shop@axb",
      transactionDate: "2026-12-20",
      sourceTimestamp: new Date("2026-12-20T06:50:54+05:30"),
      paymentMethod: "upi",
      referenceId: "600000000001",
      uncertain: [],
    });
    expect(alert.description).not.toContain("1000.50");
  });

  it("reads a Bank of Baroda ATM withdrawal, whatever its boilerplate says", () => {
    const alert = bobAlert(bobAtm, new Date("2026-09-08T08:40:00Z"));
    expect(alert).toMatchObject({
      ...bob,
      parserId: "bob.sms_atm_withdrawal",
      amountPaise: 2000_00,
      transactionType: "cash_withdrawal",
      merchant: "ATM withdrawal",
      transactionDate: "2026-09-08",
      sourceTimestamp: new Date("2026-09-08T14:09:12+05:30"),
      paymentMethod: "cash",
      referenceId: "600000000002",
      uncertain: [],
    });
    expect(alert.description).not.toContain("1000.50");
    expect(alert.description).not.toContain("reversed");
  });

  it.each(["CORNER.SHOP-1@AXB", "corner_shop.9000000001-2@axb", "9000000001@axb"])("reads the UPI ID %s", (upiId) => {
    expect(bobAlert(bobUpi.replace("corner.shop@axb", upiId))).toMatchObject({ merchant: upiId, referenceId: "600000000001" });
  });

  it("reads Bank of Baroda SMS from their masked excerpts, large amounts included", () => {
    for (const { text, small, large, paise } of [
      { text: bobUpi, small: "Rs.250.00", large: "Rs.250000.00", paise: 250_000_00 },
      { text: bobAtm, small: "Rs. 2000.00", large: "Rs. 20000.00", paise: 20_000_00 },
    ]) {
      expect(bobAlert(maskExcerpt(text))).toMatchObject({ accountLast: "4321", referenceId: null });
      const masked = maskExcerpt(text.replace(small, large).replace("1000.50", "100000.50"));
      expect(bobAlert(masked).amountPaise).toBe(paise);
    }
    expect(bobAlert(maskExcerpt(bobUpi.replace("corner.shop", "9000000001"))).merchant).toBe("••••••0001@axb");
  });

  it("keeps a Bank of Baroda SMS with an impossible date for review", () => {
    expect(parseSms(bobUpi.replace("2026:12:20", "2026:02:31"), bobReceived)?.kind).toBe("unrecognized");
    expect(parseSms(bobAtm.replace("08-09-2026", "31-02-2026"), bobReceived)?.kind).toBe("unrecognized");
  });

  it("still records a Bank of Baroda payment whose time is impossible", () => {
    expect(bobAlert(bobUpi.replace("06:50:54", "06:50:75"))).toMatchObject({ transactionDate: "2026-12-20", sourceTimestamp: null });
  });

  it("doesn't read a changed Bank of Baroda message, or another bank's, as a payment", () => {
    for (const text of [`Failed: ${bobUpi}`, `Reversed: ${bobAtm}`, bobUpi.replace("-BOB", "-XYZ"), bobUpi.replace("Dr. from", "Cr. to").replace("Cr. to corner", "Dr. from corner")]) {
      expect(parseSms(text, bobReceived), text).toBeNull();
      expect(looksLikeTransaction(text, "JK-BOBSMS-S"), text).toBe(true);
    }
  });

  it("keeps an unknown Dr./Cr. message for review", () => {
    expect(looksLikeTransaction("Rs.90.00 Cr. to A/C XXXXXX4321 by NEFT", "JK-BOBSMS-S")).toBe(true);
    expect(looksLikeTransaction(maskExcerpt("Rs.90000.00 Cr. to A/C XXXXXX4321 by NEFT"), "JK-BOBSMS-S")).toBe(true);
    for (const gap of ["  ", "\r\n", " \r\n "]) {
      expect(looksLikeTransaction(`Rs.${gap}90.00 Cr. to A/C XXXXXX4321 by NEFT`, ""), JSON.stringify(gap)).toBe(true);
      expect(looksLikeTransaction(maskExcerpt(`Rs.${gap}90000.00 Cr. to A/C XXXXXX4321 by NEFT`), ""), JSON.stringify(gap)).toBe(true);
    }
    for (const text of ["Rs.90.00 Cr to A/C XX4321", "Rs.90.00 Dr from A/C XX4321", "A/C XX4321 Cr. with Rs.90.00", "A/C XX4321 Dr for Rs.90.00", "Rs.90.00 deposited in A/C XX4321"]) {
      expect(looksLikeTransaction(text, ""), text).toBe(true);
    }
    expect(looksLikeTransaction("Consult Dr. Rao for Rs. 500 at City Clinic", "")).toBe(false);
  });

  it("doesn't guess at formats it hasn't seen", () => {
    expect(parseSms("Rs.2000.00 debited from A/c XX1234 on 24-10-26 to VPA someone@okaxis", received)).toBeNull();
  });
});
