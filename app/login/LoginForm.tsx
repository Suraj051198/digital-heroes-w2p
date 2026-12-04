"use client";

import { useActionState, useState } from "react";
import { login, signup, type AuthState } from "./actions";

const initial: AuthState = {};

export default function LoginForm({ next }: { next: string }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [state, action, pending] = useActionState(mode === "login" ? login : signup, initial);

  return (
    <div className="mx-auto w-full max-w-sm rounded-2xl border border-line bg-white p-6">
      <div className="mb-5 flex rounded-full bg-paper p-1 text-sm font-semibold" role="tablist">
        {(["login", "signup"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={`flex-1 rounded-full py-2 ${mode === m ? "bg-ink text-paper" : "text-steel"}`}
          >
            {m === "login" ? "Sign in" : "Create account"}
          </button>
        ))}
      </div>

      {/* key resets the action state when switching tabs */}
      <form action={action} key={mode} className="space-y-4">
        <input type="hidden" name="next" value={next} />
        {mode === "signup" && (
          <label className="block text-sm">
            Full name
            <input name="full_name" autoComplete="name" className="mt-1 w-full rounded-lg border border-line px-3 py-2" />
          </label>
        )}
        <label className="block text-sm">
          Email
          <input
            name="email"
            type="email"
            required
            autoComplete="email"
            className="mt-1 w-full rounded-lg border border-line px-3 py-2"
          />
        </label>
        <label className="block text-sm">
          Password
          <input
            name="password"
            type="password"
            required
            minLength={6}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            className="mt-1 w-full rounded-lg border border-line px-3 py-2"
          />
        </label>

        {state.error && (
          <p role="alert" className="text-sm text-red-600">
            {state.error}
          </p>
        )}
        {state.message && <p className="text-sm text-green-700">{state.message}</p>}

        <button
          disabled={pending}
          className="w-full rounded-full bg-accent py-3 font-semibold text-accent-ink disabled:opacity-60"
        >
          {pending ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
        </button>
      </form>
    </div>
  );
}
