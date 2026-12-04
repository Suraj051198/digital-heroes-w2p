import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Short-lived link to a private file. Pass the signed-in user's client so
 * storage policies decide: customers can only sign their own previews,
 * staff can sign anything (production files are admin-only).
 */
export async function signedUrl(
  db: SupabaseClient,
  bucket: "uploads" | "previews" | "production" | "invoices",
  path: string | null | undefined,
  seconds = 3600,
  download?: string,
): Promise<string | null> {
  if (!path) return null;
  const { data } = await db.storage.from(bucket).createSignedUrl(path, seconds, download ? { download } : undefined);
  return data?.signedUrl ?? null;
}
