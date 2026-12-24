import "server-only";
import { and, count, eq } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import { categories, users } from "@/server/db/schema";
import { recordAudit } from "@/server/audit";
import { hashPassword, MIN_PASSWORD_LENGTH } from "@/server/auth/password";
import { invalidateAllUserSessions } from "@/server/auth/session";
import { getExplainSettings } from "@/server/explain/service";
import { ensureDefaultCategories, listCategories } from "@/server/finance/categories-service";

export function validateNewPassword(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  return null;
}

// The first account. Refused once any account exists; see createReviewedUser for a second one.
export async function createOwner(database: Database, email: string, password: string) {
  const problem = validateNewPassword(password);
  if (problem) throw new Error(problem);

  const [existing] = await database.select({ n: count() }).from(users);
  if ((existing?.n ?? 0) > 0) throw new Error("A user already exists. Use reset-password instead.");

  const [user] = await database
    .insert(users)
    .values({ email: email.trim().toLowerCase(), passwordHash: await hashPassword(password) })
    .returning({ id: users.id, email: users.email });
  await recordAudit(database, { userId: user.id, entityType: "user", entityId: user.id, action: "create" });
  await ensureDefaultCategories(database, user.id);
  return user;
}

// A second login, reviewed by an existing one: same password, a copy of its active categories,
// and Explain asking from now.
export async function createReviewedUser(database: Database, input: { email: string; reviewerEmail: string; displayName: string }) {
  const email = input.email.trim().toLowerCase();
  const displayName = input.displayName.trim();
  if (!email || !displayName) throw new Error("An email and a display name are required.");

  return database.transaction(async (tx) => {
    const [reviewer] = await tx.select().from(users).where(eq(users.email, input.reviewerEmail.trim().toLowerCase()));
    if (!reviewer) throw new Error("No user with the reviewer's email.");
    if (reviewer.reviewerId) throw new Error("That user is reviewed by someone else, so can't be a reviewer.");

    const [user] = await tx
      .insert(users)
      .values({ email, displayName, reviewerId: reviewer.id, passwordHash: reviewer.passwordHash })
      .onConflictDoNothing()
      .returning({ id: users.id, email: users.email });
    if (!user) throw new Error("A user with that email already exists.");

    const source = (await listCategories(tx, reviewer.id)).filter((c) => c.isActive);
    await tx.insert(categories).values(source.map((c) => ({ userId: user.id, name: c.name, systemKey: c.systemKey })));
    const copied = new Map((await listCategories(tx, user.id)).map((c) => [c.name, c.id]));
    for (const c of source) {
      const parent = source.find((p) => p.id === c.parentCategoryId);
      if (!parent) continue;
      await tx
        .update(categories)
        .set({ parentCategoryId: copied.get(parent.name) })
        .where(and(eq(categories.userId, user.id), eq(categories.name, c.name)));
    }

    await getExplainSettings(tx, user.id);
    await recordAudit(tx, { userId: user.id, entityType: "user", entityId: user.id, action: "create" });
    return user;
  });
}

// Server-side recovery path (run over SSH). Signs out every existing session.
export async function resetPassword(database: Database, email: string, password: string) {
  const problem = validateNewPassword(password);
  if (problem) throw new Error(problem);

  const [user] = await database
    .update(users)
    .set({ passwordHash: await hashPassword(password), updatedAt: new Date() })
    .where(eq(users.email, email.trim().toLowerCase()))
    .returning({ id: users.id, email: users.email });
  if (!user) throw new Error("No user with that email.");

  await invalidateAllUserSessions(database, user.id);
  await recordAudit(database, {
    userId: user.id,
    entityType: "user",
    entityId: user.id,
    action: "password_reset",
  });
  return user;
}
