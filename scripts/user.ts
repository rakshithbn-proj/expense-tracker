// Usage:
//   npm run user:create -- you@example.com
//   npm run user:reset-password -- you@example.com
//   npm run user:add-reviewed -- them@example.com --reviewer you@example.com --name "Their name"
//   npm run user:share-account -- you@example.com --with them@example.com --account <last digits> [--yes]
// The password is prompted for (hidden). Set ET_PASSWORD only for automated setups such as E2E tests.
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { parseArgs } from "node:util";
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

function promptHidden(question: string): Promise<string> {
  let muted = false;
  const output = new Writable({
    write(chunk, _enc, cb) {
      if (!muted) process.stdout.write(chunk);
      cb();
    },
  });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
    muted = true;
  });
}

async function readPassword(): Promise<string> {
  if (process.env.ET_PASSWORD) return process.env.ET_PASSWORD;
  const first = await promptHidden("New password: ");
  const second = await promptHidden("Repeat password: ");
  if (first !== second) throw new Error("Passwords do not match.");
  return first;
}

const USAGE = "Usage: user.ts <create|reset-password> <email>\n       user.ts add-reviewed <email> --reviewer <email> --name <display name>\n       user.ts share-account <owner email> --with <email> --account <last digits> [--yes]";

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      reviewer: { type: "string" },
      name: { type: "string" },
      with: { type: "string" },
      account: { type: "string" },
      yes: { type: "boolean", default: false },
    },
  });
  const [command, email] = positionals;
  const { reviewer, name, with: withEmail, account: digits, yes } = values;
  if (!email || !["create", "reset-password", "add-reviewed", "share-account"].includes(command)) throw new Error(USAGE);
  if (command === "add-reviewed" && (!reviewer || !name)) throw new Error(USAGE);
  if (command === "share-account" && (!withEmail || !digits)) throw new Error(USAGE);

  const { db, closeDb } = await import("../src/server/db/client");
  const { createOwner, createReviewedUser, resetPassword } = await import("../src/server/users");
  const { shareAccount } = await import("../src/server/sharing/service");
  try {
    if (command === "add-reviewed") {
      const user = await createReviewedUser(db(), { email, reviewerEmail: reviewer!, displayName: name! });
      console.log(`Created ${user.email}, same password as ${reviewer!.trim().toLowerCase()}.`);
    } else if (command === "share-account") {
      const { account, past, copied } = await shareAccount(db(), { ownerEmail: email, withEmail: withEmail!, digits: digits!, dryRun: !yes });
      console.log(
        yes
          ? `${account}: ${copied} past transactions copied to ${withEmail}. New ones will be copied too.`
          : `${account}: ${past} past transactions would be copied to ${withEmail}. Run again with --yes.`,
      );
    } else {
      const password = await readPassword();
      const user = command === "create" ? await createOwner(db(), email, password) : await resetPassword(db(), email, password);
      console.log(command === "create" ? `Created ${user.email}` : `Password reset for ${user.email}; all sessions signed out.`);
    }
  } finally {
    await closeDb();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
