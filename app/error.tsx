"use client";

import Link from "next/link";
import { useEffect } from "react";

/** Any unexpected server/render error lands here instead of a blank page. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
    // A tab opened before a redeploy still runs the old page code: its buttons call
    // server actions / chunks the new deployment doesn't have. Reload once to get fresh code.
    const stale = /Failed to find Server Action|Server Action .* was not found|ChunkLoadError|Loading chunk .* failed|dynamically imported module/i.test(
      error.message ?? "",
    );
    const last = Number(sessionStorage.getItem("dh-stale-reload") ?? 0);
    if (stale && Date.now() - last > 60_000) {
      sessionStorage.setItem("dh-stale-reload", String(Date.now()));
      window.location.reload();
    }
  }, [error]);
  return (
    <main className="mx-auto flex min-h-[70dvh] max-w-lg flex-col items-center justify-center px-4 text-center">
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-accent">Something went wrong</p>
      <h1 className="mt-3 font-display text-4xl">That didn&apos;t print right.</h1>
      <p className="mt-3 text-steel">
        Nothing was charged or changed by this error. Try again, or go back to your account.
        {error.digest && <span className="mt-2 block font-mono text-xs">Ref: {error.digest}</span>}
      </p>
      <div className="mt-6 flex gap-3">
        <button onClick={reset} className="rounded-full bg-accent px-5 py-2.5 font-semibold text-accent-ink">
          Try again
        </button>
        <Link href="/" className="rounded-full border border-ink px-5 py-2.5 font-semibold">
          Home
        </Link>
      </div>
    </main>
  );
}
