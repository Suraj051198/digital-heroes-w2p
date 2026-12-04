import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

/**
 * GET /api/admin/files/:id — download one production file (admin only).
 * The row is read through RLS (production_files is admin-only) and the
 * storage link is signed with the admin's own session, then redirected to.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (profile?.role !== "admin") return NextResponse.json({ error: "Staff only" }, { status: 403 });

  const { data: file } = await supabase.from("production_files").select("storage_path").eq("id", id).single();
  if (!file) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const name = file.storage_path.split("/").pop() ?? "file";
  const { data } = await supabase.storage.from("production").createSignedUrl(file.storage_path, 300, { download: name });
  if (!data?.signedUrl) return NextResponse.json({ error: "File missing from storage. Regenerate it." }, { status: 404 });
  return NextResponse.redirect(data.signedUrl);
}
