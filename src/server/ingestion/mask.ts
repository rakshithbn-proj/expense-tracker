// Masking for the short excerpts kept (7 days) when an alert or SMS can't be read automatically.
// Long digit runs (card, account and reference numbers) keep only their last 4 digits.
// Amounts ("Rs.25000.00", up to 9 digits) stay readable, so a Retry can still record the payment.
// Codes after "OTP", "password", "PIN" or "CVV" are blanked completely.
export function maskExcerpt(text: string): string {
  return text
    .replace(/\b(OTP|one[- ]time password|password|PIN|CVV)(\W{0,12}(?:is\W{1,3})?)[\d•*]{3,}/gi, "$1$2••••")
    .replace(/(?<!\d)(?!(?<=(?:₹|\bRs\.?|\bINR)\s*)\d{5,9}(?!\d))\d{5,}/gi, (d) => "•".repeat(d.length - 4) + d.slice(-4))
    .slice(0, 1500);
}
