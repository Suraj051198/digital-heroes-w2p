"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth/roles";

const Profile = z.object({
  full_name: z.string().trim().max(100),
  company: z.string().trim().max(120),
  phone: z
    .string()
    .trim()
    .max(20)
    .regex(/^[+\d\s()-]*$/, "Phone can only contain digits, spaces, +, - and brackets."),
});

/** Customers edit their own profile; role and email are protected by a DB trigger. */
export async function updateProfile(formData: FormData) {
  const { supabase, user } = await requireUser();
  const parsed = Profile.safeParse({
    full_name: formData.get("full_name") ?? "",
    company: formData.get("company") ?? "",
    phone: formData.get("phone") ?? "",
  });
  if (!parsed.success) redirect(`/dashboard?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  const { error } = await supabase
    .from("profiles")
    .update({ full_name: parsed.data.full_name, company: parsed.data.company || null, phone: parsed.data.phone || null })
    .eq("id", user.id);
  if (error) redirect(`/dashboard?error=${encodeURIComponent("Could not save your profile.")}`);
  revalidatePath("/dashboard");
  redirect("/dashboard?msg=Profile+saved");
}
