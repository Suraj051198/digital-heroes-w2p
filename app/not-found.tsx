import Link from "next/link";
import SiteHeader from "@/components/SiteHeader";

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto flex min-h-[60dvh] max-w-lg flex-col items-center justify-center px-4 text-center">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-accent">404 · off the sheet</p>
        <h1 className="mt-3 font-display text-4xl">We can&apos;t find that page.</h1>
        <p className="mt-3 text-steel">It may have moved, or the order or design isn&apos;t on your account.</p>
        <div className="mt-6 flex gap-3">
          <Link href="/" className="rounded-full bg-accent px-5 py-2.5 font-semibold text-accent-ink">
            Browse products
          </Link>
          <Link href="/dashboard" className="rounded-full border border-ink px-5 py-2.5 font-semibold">
            My account
          </Link>
        </div>
      </main>
    </>
  );
}
