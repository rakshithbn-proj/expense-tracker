import { isValidDate } from "@/lib/dates";
import { amount, cleanMerchant, dateUncertainty, istTimestamp, parseDayFirst, parseMonthName } from "../email/parse-helpers";
import type { ParsedAlert, ParseResult } from "../email/types";

// Bank SMS formats, each written from a real SMS. Matched on the text alone: the Shortcut that
// forwards them is authenticated by its device key, and Indian bank sender IDs are registered.

const icici = { institutionKey: "icici", institutionName: "ICICI Bank" } as const;

// "ICICI Bank Acct XX123 debited for Rs 5.00 on 26-Oct-26; RAVI KUMAR S credited. UPI:630012345678.
// Call 18002662 for dispute. SMS BLOCK 123 to 9215676766."
const ICICI_ACCT_UPI_DEBIT =
  /ICICI Bank Acct XX(\d{2,6}) debited for (?:Rs\.?|INR)\s?([\d,]+(?:\.\d{1,2})?) on (\d{1,2}-[A-Za-z]{3}-\d{2,4}); (.+?) credited\.(?:\s*UPI:\s*([^\s.]+))?/i;

// "ICICI Bank Acc XX123 debited Rs. 32,000.00 on 07-Nov-26 InfoBIL*NEFT*IN12.Avl Bal Rs. 60,000.92.
// To dispute call 18002662 or SMS BLOCK 123 to 9215676766". The "Info" text names the channel,
// not a payee.
const ICICI_ACC_INFO_DEBIT =
  /ICICI Bank Acc XX(\d{2,6}) debited (?:Rs\.?|INR)\s?([\d,]+(?:\.\d{1,2})?) on (\d{1,2}-[A-Za-z]{3}-\d{2,4}) ?Info ?(.+?)\.\s?Avl Bal/i;

// "ICICI Bank Savings Account XX123 is debited for Rs 100.00 on 24-Dec-26 at 11:17:26 for payment to
// RAVI KUMAR S  from UPI App. UPI Ref. No.: 630012345678. Call 18002662 for dispute."
const ICICI_SAVINGS_UPI_DEBIT =
  /^ICICI Bank Savings Account XX(\d{2,6}) is debited for (?:Rs\.?|INR)\s?([\d,]+(?:\.\d{1,2})?) on (\d{1,2}-[A-Za-z]{3}-\d{2,4}) at (\d{1,2}:\d{2}:\d{2}) for payment to (.+?) from UPI App\.(?: ?UPI Ref\. No\.: ?([\d•]+))?/i;

// "Rs 199.00 successfully debited from ICICI Bank XX123 on 20-Dec-26 towards APPLE MEDIA SER via UPI
// AutoPay mandate . RRN: 630012345678". The notice sent beforehand ("will be debited") isn't a payment.
const ICICI_AUTOPAY_DEBIT =
  /^(?:Rs\.?|INR) ?([\d,]+(?:\.\d{1,2})?) successfully debited from ICICI Bank XX(\d{2,6}) on (\d{1,2}-[A-Za-z]{3}-\d{2,4}) towards (.+?) via UPI AutoPay mandate ?\.?(?: ?RRN: ?([\d•]+))?/i;

const channelMethod = (info: string) =>
  /\b(?:NEFT|IMPS|RTGS)\b|\*(?:NEFT|IMPS|RTGS)\*/i.test(info) ? ("net_banking" as const) : /\bUPI\b/i.test(info) ? ("upi" as const) : ("unknown" as const);

const sbi = { institutionKey: "sbi", institutionName: "State Bank of India" } as const;

// "Your A/C XXXXX123456 Debited INR 16,800.00 on 10/11/26 -Transferred to Mr. A B KUMAR.
// Avl Balance INR 73,989.95-SBI". The account digits may already be masked ("XXXXX••3456") when
// a kept excerpt is replayed, so only the last four are read.
const SBI_ACCT_TRANSFER_DEBIT =
  /Your A\/C [X*•\d]*?(\d{4}) Debited INR ([\d,]+(?:\.\d{1,2})?) on (\d{1,2}\/\d{1,2}\/\d{2,4}) ?-? ?Transferred to (.+?)\.? Avl Bal(?:ance)? INR [\d,]+(?:\.\d{1,2})? ?-? ?SBI\b/i;

const bob = { institutionKey: "bankofbaroda", institutionName: "Bank of Baroda" } as const;

// Both formats must start the message and end with the bank's "-BOB" helpline, so "Failed: Rs..."
// or another bank's similar wording waits for review. Group 1 is the description: no balance.
// "Rs.250.00 Dr. from A/C XXXXXX4321 and Cr. to corner.shop@axb. Ref:600000000001.
// AvlBal:Rs1000.50(2026:12:20 06:50:54). Not you? Call 18005700/5000-BOB". A kept excerpt has "•"
// for most digits of the reference and of a digits-only UPI ID.
const BOB_UPI_DEBIT =
  /^(Rs\.? ?([\d,]+(?:\.\d{1,2})?) Dr\. from A\/C [X*•\d]*?(\d{4}) and Cr\. to ([\w.•-]+@[\w.-]+?)\.? Ref: ?([\d•]+))\.? AvlBal:[^(]*\((\d{4}:\d{2}:\d{2}) (\d{2}:\d{2}:\d{2})\).*-BOB\b/i;

// "Rs. 2000.00 withdrawn from A/c ... 4321 at ATM TID 00000001 Ref. 600000000002 Avlbl Amt:Rs.
// 1000.50(08-09-2026 14:09:12). In case your a/c is debited but cash is not dispensed from the ATM,
// the transaction will be automatically reversed within 48 hours. ... call 18005700-BOB."
const BOB_ATM_WITHDRAWAL =
  /^(Rs\.? ?([\d,]+(?:\.\d{1,2})?) withdrawn from A\/c [X*•.\d ]*?(\d{4}) at ATM TID \S+ Ref\. ?([\d•]+))\.? Avlbl Amt:[^(]*\((\d{2}-\d{2}-\d{4}) (\d{2}:\d{2}:\d{2})\).*-BOB\b/i;

const withoutTitle = (name: string) => name.replace(/^(?:Mr|Mrs|Ms|Dr)(?:\.\s*|\s+)/i, "");

export function parseSms(text: string, receivedAt: Date): ParseResult | null {
  const flat = text.replace(/\s+/g, " ").trim();
  return (
    parseIciciAcctUpiDebit(flat, receivedAt) ??
    parseIciciSavingsUpiDebit(flat, receivedAt) ??
    parseIciciAutopayDebit(flat, receivedAt) ??
    parseIciciAccInfoDebit(flat, receivedAt) ??
    parseSbiAcctTransferDebit(flat, receivedAt) ??
    parseBob(flat, receivedAt)
  );
}

function parseBob(flat: string, receivedAt: Date): ParseResult | null {
  const upi = BOB_UPI_DEBIT.exec(flat);
  const atm = upi ? null : BOB_ATM_WITHDRAWAL.exec(flat);
  const m = upi ?? atm;
  if (!m) return null;
  const [reference, day, time] = m.slice(-3);
  const yearFirst = day.replaceAll(":", "-");
  const date = atm ? parseDayFirst(day) : isValidDate(yearFirst) ? yearFirst : null;
  if (!date) return { kind: "unrecognized", reason: `bank of baroda sms: unreadable date "${day}"` };
  const alert: ParsedAlert = {
    ...bob,
    accountType: "bank_account",
    accountLast: m[3],
    amountPaise: amount(m[2]),
    currency: "INR",
    direction: "debit",
    status: "posted",
    description: m[1],
    transactionDate: date,
    sourceTimestamp: istTimestamp(date, time),
    // A masked excerpt (replayed on Retry) has lost the reference digits.
    referenceId: /^\d{6,}$/.test(reference) ? reference : null,
    uncertain: dateUncertainty(date, receivedAt),
    ...(atm
      ? { parserId: "bob.sms_atm_withdrawal", transactionType: "cash_withdrawal", merchant: "ATM withdrawal", paymentMethod: "cash" }
      : { parserId: "bob.sms_upi_debit", transactionType: "purchase", merchant: cleanMerchant(m[4]), paymentMethod: "upi" }),
  };
  return { kind: "transaction", alert };
}

function parseIciciAccInfoDebit(flat: string, receivedAt: Date): ParseResult | null {
  const m = ICICI_ACC_INFO_DEBIT.exec(flat);
  if (!m) return null;
  const date = parseMonthName(m[3]);
  if (!date) return { kind: "unrecognized", reason: `icici sms: unreadable date "${m[3]}"` };
  const alert: ParsedAlert = {
    parserId: "icici.sms_acc_info_debit",
    ...icici,
    accountType: "bank_account",
    accountLast: m[1],
    amountPaise: amount(m[2]),
    currency: "INR",
    direction: "debit",
    transactionType: "purchase",
    status: "posted",
    // No payee in this format; the description keeps the bank's "Info" text.
    merchant: null,
    description: `ICICI Bank Acc XX${m[1]} debited ${m[2]} on ${m[3]} Info ${m[4].trim()}`,
    transactionDate: date,
    sourceTimestamp: null,
    paymentMethod: channelMethod(m[4]),
    referenceId: null,
    uncertain: dateUncertainty(date, receivedAt),
  };
  return { kind: "transaction", alert };
}

function parseSbiAcctTransferDebit(flat: string, receivedAt: Date): ParseResult | null {
  const m = SBI_ACCT_TRANSFER_DEBIT.exec(flat);
  if (!m) return null;
  const date = parseDayFirst(m[3]);
  if (!date) return { kind: "unrecognized", reason: `sbi sms: unreadable date "${m[3]}"` };
  const alert: ParsedAlert = {
    parserId: "sbi.sms_acct_transfer_debit",
    ...sbi,
    accountType: "bank_account",
    accountLast: m[1],
    amountPaise: amount(m[2]),
    currency: "INR",
    direction: "debit",
    // A transfer to the user's own name becomes an own-account transfer at ingestion.
    transactionType: "purchase",
    status: "posted",
    merchant: cleanMerchant(withoutTitle(m[4])),
    description: m[0].trim(),
    transactionDate: date,
    sourceTimestamp: null,
    // "Transferred to" doesn't say whether it went by UPI, IMPS or NEFT.
    paymentMethod: "unknown",
    referenceId: null,
    uncertain: dateUncertainty(date, receivedAt),
  };
  return { kind: "transaction", alert };
}

function parseIciciAcctUpiDebit(flat: string, receivedAt: Date): ParseResult | null {
  const m = ICICI_ACCT_UPI_DEBIT.exec(flat);
  if (!m) return null;
  const date = parseMonthName(m[3]);
  if (!date) return { kind: "unrecognized", reason: `icici sms: unreadable date "${m[3]}"` };
  const alert: ParsedAlert = {
    parserId: "icici.sms_acct_upi_debit",
    ...icici,
    accountType: "bank_account",
    accountLast: m[1],
    amountPaise: amount(m[2]),
    currency: "INR",
    direction: "debit",
    transactionType: "purchase",
    status: "posted",
    // The payee's name as the bank states it; the SMS doesn't say which UPI app was used.
    merchant: cleanMerchant(m[4]),
    description: m[0].trim(),
    transactionDate: date,
    sourceTimestamp: null,
    paymentMethod: "upi",
    // A masked excerpt (replayed on Retry) has lost the reference digits.
    referenceId: m[5] && /^\d{6,}$/.test(m[5]) ? m[5] : null,
    uncertain: dateUncertainty(date, receivedAt),
  };
  return { kind: "transaction", alert };
}

function parseIciciSavingsUpiDebit(flat: string, receivedAt: Date): ParseResult | null {
  const m = ICICI_SAVINGS_UPI_DEBIT.exec(flat);
  if (!m) return null;
  const date = parseMonthName(m[3]);
  if (!date) return { kind: "unrecognized", reason: `icici sms: unreadable date "${m[3]}"` };
  const alert: ParsedAlert = {
    parserId: "icici.sms_savings_upi_debit",
    ...icici,
    accountType: "bank_account",
    accountLast: m[1],
    amountPaise: amount(m[2]),
    currency: "INR",
    direction: "debit",
    transactionType: "purchase",
    status: "posted",
    // "from UPI App" is the bank's fixed wording; it doesn't say which app was used.
    merchant: cleanMerchant(m[5]),
    description: m[0].trim(),
    transactionDate: date,
    sourceTimestamp: istTimestamp(date, m[4]),
    paymentMethod: "upi",
    // A masked excerpt (replayed on Retry) has lost the reference digits.
    referenceId: m[6] && /^\d{6,}$/.test(m[6]) ? m[6] : null,
    uncertain: dateUncertainty(date, receivedAt),
  };
  return { kind: "transaction", alert };
}

function parseIciciAutopayDebit(flat: string, receivedAt: Date): ParseResult | null {
  const m = ICICI_AUTOPAY_DEBIT.exec(flat);
  if (!m) return null;
  const date = parseMonthName(m[3]);
  if (!date) return { kind: "unrecognized", reason: `icici sms: unreadable date "${m[3]}"` };
  const alert: ParsedAlert = {
    parserId: "icici.sms_autopay_debit",
    ...icici,
    accountType: "bank_account",
    accountLast: m[2],
    amountPaise: amount(m[1]),
    currency: "INR",
    direction: "debit",
    transactionType: "purchase",
    status: "posted",
    merchant: cleanMerchant(m[4]),
    description: m[0].trim(),
    transactionDate: date,
    sourceTimestamp: null,
    paymentMethod: "upi",
    // A masked excerpt (replayed on Retry) has lost the reference digits.
    referenceId: m[5] && /^\d{6,}$/.test(m[5]) ? m[5] : null,
    uncertain: dateUncertainty(date, receivedAt),
  };
  return { kind: "transaction", alert };
}
