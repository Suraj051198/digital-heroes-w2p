import "server-only";
import { redirect } from "next/navigation";
import { getSession, type Role } from "./session";

export type { Role };

/** Use at the top of every Server Action / page that needs a signed-in user. */
export async function requireUser() {
  const s = await getSession();
  if (!s.user) redirect("/login");
  return { supabase: s.supabase, user: s.user, role: s.role ?? ("customer" as Role), fullName: s.fullName };
}

/** Admin-only actions. Middleware guards /admin pages; this guards the actions themselves. */
export async function requireAdmin() {
  const ctx = await requireUser();
  if (ctx.role !== "admin") redirect("/dashboard");
  return ctx;
}
