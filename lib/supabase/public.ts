import { createClient } from "@supabase/supabase-js";

/**
 * Anonymous, cookie-less client for public data (divisions, gallery).
 * No session means pages using it can be statically cached. RLS applies.
 * Returns null before Supabase is configured (first local run).
 */
export function createPublicClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return null;
  return createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
}
