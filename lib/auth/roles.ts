import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type Role = "customer" | "admin";

/** Use at the top of every Server Action / page that needs a signed-in user. */
export async function requireUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("profiles").select("role, full_name").eq("id", user.id).single();
  return { supabase, user, role: (profile?.role ?? "customer") as Role, fullName: profile?.full_name ?? "" };
}

/** Admin-only actions. Middleware guards /admin pages; this guards the actions themselves. */
export async function requireAdmin() {
  const ctx = await requireUser();
  if (ctx.role !== "admin") redirect("/dashboard");
  return ctx;
}
