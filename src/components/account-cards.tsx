import Link from "next/link";
import type { ACCOUNT_TYPES } from "@/lib/finance-types";

type Account = {
  id: string;
  institutionName: string;
  accountName: string;
  accountType: (typeof ACCOUNT_TYPES)[number];
  maskedIdentifier: string | null;
  isActive: boolean;
};

const MATERIALS = ["bank-card-graphite", "bank-card-pine", "bank-card-stone"];
const KINDS: Partial<Record<Account["accountType"], string>> = { credit_card: "Credit card", bank_account: "Bank account", wallet: "Wallet" };
const ORDER = Object.keys(KINDS);

// Accounts that can be drawn as a card, credit cards first. At most three fit the stack.
export function cardAccounts(accounts: Account[]) {
  return accounts
    .filter((a) => a.isActive && KINDS[a.accountType])
    .sort((a, b) => ORDER.indexOf(a.accountType) - ORDER.indexOf(b.accountType))
    .slice(0, MATERIALS.length);
}

// A stack of cards, front one last. Each opens that account's payments for the period.
export function AccountCards({ accounts, query }: { accounts: Account[]; query: string }) {
  return (
    <ul className="flex flex-col">
      {accounts
        .map((a, i) => ({ a, material: MATERIALS[i], front: i === 0 }))
        .reverse()
        .map(({ a, material, front }, i) => (
          <li key={a.id} className={i > 0 ? "-mt-5" : undefined}>
            <Link
              href={`/transactions?${query}&account=${a.id}`}
              className={`bank-card ${material} relative flex flex-col rounded-2xl px-5 pt-4 ${front ? "h-44 pb-4 lg:h-48" : "h-16"}`}
              data-testid="account-card"
            >
              <span className="flex items-baseline justify-between gap-4 text-sm">
                <span className="truncate">
                  {a.institutionName} {a.accountName}
                </span>
                {a.maskedIdentifier && <span className="shrink-0 tabular-nums">•• {a.maskedIdentifier}</span>}
              </span>
              {front && (
                <>
                  <span className="bank-card-chip mt-8 h-7 w-10 rounded-md" aria-hidden />
                  <span className="mt-auto text-xs opacity-70">{KINDS[a.accountType]}</span>
                </>
              )}
            </Link>
          </li>
        ))}
    </ul>
  );
}
