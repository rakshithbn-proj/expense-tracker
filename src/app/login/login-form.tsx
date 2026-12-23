"use client";

import { useActionState } from "react";
import { login, type LoginState } from "./actions";

const initialState: LoginState = { error: null };

export function LoginForm() {
  const [state, formAction, pending] = useActionState(login, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1.5 text-sm text-muted [&>input]:text-foreground">
        Email
        <input
          name="email"
          type="email"
          autoComplete="username"
          required
          className="h-12 rounded-[10px] border border-border bg-background px-3 text-base outline-none transition-colors focus:border-brand"
        />
      </label>
      <label className="flex flex-col gap-1.5 text-sm text-muted [&>input]:text-foreground">
        Password
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className="h-12 rounded-[10px] border border-border bg-background px-3 text-base outline-none transition-colors focus:border-brand"
        />
      </label>
      <p role="alert" aria-live="polite" className="min-h-5 text-sm text-danger">
        {state.error}
      </p>
      <button
        type="submit"
        disabled={pending}
        className="h-12 rounded-[10px] bg-button px-4 text-base font-medium text-button-contrast transition-[opacity,transform] hover:opacity-90 active:scale-[0.98] disabled:opacity-60"
      >
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
