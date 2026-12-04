"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/roles";

/**
 * Catalogue management. All writes go through the admin's own session, so
 * RLS ("admin write" policies) is the final check, after requireAdmin().
 */

const done = (msg: string) => `/admin/products?msg=${encodeURIComponent(msg)}`;
const fail = (msg: string) => `/admin/products?error=${encodeURIComponent(msg)}`;
const num = z.coerce.number().finite();
const int = z.coerce.number().int();

const ProductForm = z
  .object({
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().max(300),
    base_price_rupees: num.min(0).max(1_000_000),
    price_per_cm2_paise: num.min(0).max(100_000),
    min_width_mm: int.min(1),
    max_width_mm: int.max(5000),
    min_height_mm: int.min(1),
    max_height_mm: int.max(5000),
    default_width_mm: int,
    default_height_mm: int,
    min_qty: int.min(1).max(100_000),
    bleed_mm: num.min(0).max(10),
    dpi: int.min(72).max(1200),
    supports_csv: z.boolean(),
    is_active: z.boolean(),
  })
  .refine((p) => p.min_width_mm <= p.default_width_mm && p.default_width_mm <= p.max_width_mm, "Default width must be between min and max.")
  .refine((p) => p.min_height_mm <= p.default_height_mm && p.default_height_mm <= p.max_height_mm, "Default height must be between min and max.");

export async function updateProduct(productId: string, formData: FormData) {
  const { supabase } = await requireAdmin();
  if (!z.string().uuid().safeParse(productId).success) redirect(fail("Bad product id."));
  const raw = Object.fromEntries(formData.entries());
  const parsed = ProductForm.safeParse({ ...raw, supports_csv: raw.supports_csv === "on", is_active: raw.is_active === "on" });
  if (!parsed.success) redirect(fail(parsed.error.issues[0].message));
  const { base_price_rupees, ...rest } = parsed.data;
  const { error } = await supabase
    .from("products")
    .update({ ...rest, base_price_paise: Math.round(base_price_rupees * 100) })
    .eq("id", productId);
  if (error) redirect(fail(error.message));
  revalidatePath("/admin/products");
  revalidatePath("/products", "layout");
  redirect(done(`Saved ${parsed.data.name}.`));
}

export async function updatePrintArea(templateId: string, formData: FormData) {
  const { supabase } = await requireAdmin();
  if (!z.string().uuid().safeParse(templateId).success) redirect(fail("Bad template id."));
  const area = z.object({ x: num.min(0), y: num.min(0), w: num.positive(), h: num.positive() }).safeParse(Object.fromEntries(formData.entries()));
  if (!area.success) redirect(fail("Print area values must be positive numbers (mm)."));
  const { data: tpl } = await supabase.from("templates").select("width_mm, height_mm, name").eq("id", templateId).single();
  if (!tpl) redirect(fail("Template not found."));
  const a = area.data;
  if (a.x + a.w > Number(tpl.width_mm) || a.y + a.h > Number(tpl.height_mm)) {
    redirect(fail(`The print area must fit inside the ${tpl.width_mm} × ${tpl.height_mm} mm template.`));
  }
  const { error } = await supabase.from("templates").update({ print_area: a }).eq("id", templateId);
  if (error) redirect(fail(error.message));
  revalidatePath("/admin/products");
  redirect(done(`Print area updated on "${tpl.name}". New designs use it; existing designs keep the area they were created with.`));
}

const slug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Slug: lowercase letters, numbers and dashes.")
  .max(60);

export async function addDivision(formData: FormData) {
  const { supabase } = await requireAdmin();
  const parsed = z
    .object({ slug, name: z.string().trim().min(2).max(60), tagline: z.string().trim().max(120) })
    .safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) redirect(fail(parsed.error.issues[0].message));
  const { data: last } = await supabase.from("divisions").select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();
  const { error } = await supabase.from("divisions").insert({ ...parsed.data, sort_order: (last?.sort_order ?? 0) + 1 });
  if (error) redirect(fail(error.code === "23505" ? "That slug is taken." : error.message));
  revalidatePath("/", "layout");
  redirect(done(`Division "${parsed.data.name}" added. Duplicate a product into it to start selling.`));
}

/**
 * New product from an existing one: copies pricing, option groups/values,
 * product-specific volume tiers and templates. Created inactive so it can be
 * checked before going live.
 */
export async function duplicateProduct(productId: string, formData: FormData) {
  const { supabase } = await requireAdmin();
  const parsed = z
    .object({ division_id: z.string().uuid(), name: z.string().trim().min(2).max(80), slug })
    .safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success || !z.string().uuid().safeParse(productId).success) redirect(fail(parsed.error?.issues[0].message ?? "Bad input."));

  const { data: src } = await supabase.from("products").select("*").eq("id", productId).single();
  if (!src) redirect(fail("Product not found."));
  const { id: _id, created_at: _c, ...fields } = src;
  void _id;
  void _c;
  const { data: copy, error } = await supabase
    .from("products")
    .insert({ ...fields, ...parsed.data, is_active: false })
    .select("id")
    .single();
  if (error || !copy) redirect(fail(error?.code === "23505" ? "That slug is taken." : (error?.message ?? "Could not copy.")));

  const [{ data: groups }, { data: tiers }, { data: templates }] = await Promise.all([
    supabase.from("option_groups").select("key, label, required, sort_order, option_values(label, modifier_type, modifier_value, is_default, sort_order)").eq("product_id", productId),
    supabase.from("quantity_tiers").select("min_qty, discount_pct").eq("product_id", productId),
    supabase.from("templates").select("name, width_mm, height_mm, print_area, placeholders, background_url, is_default").eq("product_id", productId),
  ]);
  for (const g of groups ?? []) {
    const { option_values, ...gf } = g;
    const { data: ng } = await supabase.from("option_groups").insert({ ...gf, product_id: copy.id }).select("id").single();
    if (ng && option_values?.length) await supabase.from("option_values").insert(option_values.map((v) => ({ ...v, group_id: ng.id })));
  }
  if (tiers?.length) await supabase.from("quantity_tiers").insert(tiers.map((t) => ({ ...t, product_id: copy.id })));
  if (templates?.length) await supabase.from("templates").insert(templates.map((t) => ({ ...t, product_id: copy.id })));

  revalidatePath("/admin/products");
  redirect(done(`Created "${parsed.data.name}" (inactive). Review it, then tick Active.`));
}
