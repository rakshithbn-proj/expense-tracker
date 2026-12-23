import { redirect } from "next/navigation";
import { Figure } from "@/components/figure";
import { getCurrentUser } from "@/server/auth/dal";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in · Expenses" };

export default async function LoginPage() {
  if (await getCurrentUser()) redirect("/");

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-5 py-10 lg:flex-row lg:gap-20">
      <div className="w-44 [--hairline-plate:var(--background)] lg:w-[30rem]">
        <Figure name="vault" />
      </div>
      <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-8">
        <h1 className="text-2xl font-medium">Expenses</h1>
        <p className="mt-1 mb-6 text-sm text-muted">Sign in to your private tracker</p>
        <LoginForm />
      </div>
    </main>
  );
}
