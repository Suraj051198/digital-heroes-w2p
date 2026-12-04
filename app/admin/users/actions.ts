"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/roles";

/** Promote / demote. Uses the admin's own session: RLS + the protect_role trigger both check is_admin(). */
export async function setRole(userId: string, role: "customer" | "admin") {
  const { supabase, user } = await requireAdmin();
  if (!z.string().uuid().safeParse(userId).success || !["customer", "admin"].includes(role)) redirect("/admin/users");
  if (userId === user.id) redirect("/admin/users?error=You+can%27t+change+your+own+role.");
  const { error } = await supabase.from("profiles").update({ role }).eq("id", userId);
  if (error) redirect(`/admin/users?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/admin/users");
  redirect(`/admin/users?msg=${role === "admin" ? "Promoted+to+staff" : "Changed+to+customer"}`);
}
