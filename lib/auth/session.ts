import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export type Role = "customer" | "admin";

/**
 * The signed-in user and their role, looked up ONCE per request. The header
 * and the page both need it; without the cache each did its own auth check +
 * profile query, doubling database round trips on every page.
 */
export const getSession = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { supabase, user: null, role: null as Role | null, fullName: "" };
  const { data: profile } = await supabase.from("profiles").select("role, full_name").eq("id", user.id).single();
  return { supabase, user, role: (profile?.role ?? "customer") as Role, fullName: (profile?.full_name ?? "") as string };
});
