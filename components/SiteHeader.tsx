import Link from "next/link";
import { getSession } from "@/lib/auth/session";
import { logout } from "@/app/login/actions";
import SubmitButton from "@/components/SubmitButton";

/** Shared header. Server component: reads the session so it can show Sign in / Dashboard / Sign out. */
export default async function SiteHeader() {
  let signedIn = false;
  let isAdmin = false;
  if (process.env.NEXT_PUBLIC_SUPABASE_URL) {
    const { user, role } = await getSession(); // shared with the page: one auth check per request
    signedIn = !!user;
    isAdmin = role === "admin";
  }
  return (
    <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
      <Link href="/" className="font-display text-xl tracking-wide">
        DIGITAL HEROES
      </Link>
      <nav className="flex items-center gap-4 text-sm">
        <Link href="/gallery" className="hidden text-steel hover:text-ink sm:inline">
          Gallery
        </Link>
        {signedIn ? (
          <>
            {isAdmin && (
              <Link href="/admin" className="text-steel hover:text-ink">
                Admin
              </Link>
            )}
            {!isAdmin && (
              <Link href="/dashboard" className="text-steel hover:text-ink">
                My account
              </Link>
            )}
            <form action={logout}>
              <SubmitButton className="rounded-full border border-line px-4 py-2 font-semibold hover:border-ink">Sign out</SubmitButton>
            </form>
          </>
        ) : (
          <Link href="/login" className="rounded-full bg-ink px-4 py-2 font-semibold text-paper">
            Sign in
          </Link>
        )}
      </nav>
    </header>
  );
}
