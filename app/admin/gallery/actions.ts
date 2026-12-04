"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/roles";
import { sniffArtwork } from "@/lib/design/artwork-file";

const MAX = 5 * 1024 * 1024;

/** Staff upload shop-floor photos into gallery/{division-slug}/ (public bucket). */
export async function uploadPhoto(formData: FormData) {
  const { supabase } = await requireAdmin();
  const division = z.string().regex(/^[a-z0-9-]+$/).safeParse(formData.get("division"));
  const file = formData.get("photo");
  if (!division.success) redirect("/admin/gallery?error=Pick+a+division");
  if (!(file instanceof File) || file.size === 0) redirect("/admin/gallery?error=Choose+a+photo");
  if (file.size > MAX) redirect("/admin/gallery?error=Photos+must+be+5+MB+or+smaller");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffArtwork(bytes);
  const isWebp = new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP";
  if (kind !== "png" && kind !== "jpg" && !isWebp) redirect("/admin/gallery?error=Use+a+JPG,+PNG+or+WebP+photo");
  const ext = isWebp ? "webp" : kind;
  const path = `${division.data}/${Date.now()}-${crypto.randomUUID().slice(0, 6)}.${ext}`;
  const { error } = await supabase.storage.from("gallery").upload(path, bytes, { contentType: isWebp ? "image/webp" : `image/${kind === "jpg" ? "jpeg" : "png"}` });
  if (error) redirect(`/admin/gallery?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/gallery");
  revalidatePath("/admin/gallery");
  redirect("/admin/gallery?msg=Photo+added");
}

export async function deletePhoto(path: string) {
  const { supabase } = await requireAdmin();
  if (!/^[a-z0-9-]+\/[\w.-]+$/.test(path)) redirect("/admin/gallery?error=Bad+path");
  await supabase.storage.from("gallery").remove([path]);
  revalidatePath("/gallery");
  revalidatePath("/admin/gallery");
  redirect("/admin/gallery?msg=Photo+removed");
}
