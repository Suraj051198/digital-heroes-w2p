import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { logout } from "@/app/login/actions";

/** Shared header. Server component: reads the session so it can show Sign in / Dashboard / Sign out. */
export default async function SiteHeader() {
  let signedIn = false;
  let isAdmin = false;
  if (process.env.NEXT_PUBLIC_SUPABASE_URL) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    signedIn = !!user;
    if (user) {
      const { data: p } = await supabase.from("profiles").select("role").eq("id", user.id).single();
      isAdmin = p?.role === "admin";
    }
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
              <button className="rounded-full border border-line px-4 py-2 font-semibold hover:border-ink">Sign out</button>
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
