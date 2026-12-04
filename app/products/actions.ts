"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { buildDocFromTemplate } from "@/lib/design/from-template";
import { QuoteConfigError, quoteForConfig } from "@/lib/pricing/server-quote";
import { createClient } from "@/lib/supabase/server";

const Config = z.object({
  productId: z.string().uuid(),
  widthMm: z.number().positive(),
  heightMm: z.number().positive(),
  quantity: z.number().int().positive(),
  options: z.record(z.string(), z.string().uuid()),
});

/** "Customize design": validates the configuration on the server, creates a design from the template, opens the editor. */
export async function startDesign(formData: FormData) {
  const returnTo = String(formData.get("returnTo") ?? "/");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(returnTo.startsWith("/") ? returnTo : "/")}`);

  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("config")));
  } catch {
    redirect(returnTo);
  }
  const parsed = Config.safeParse(raw);
  if (!parsed.success) redirect(returnTo);
  const cfg = parsed.data;

  try {
    await quoteForConfig(supabase, cfg); // rejects bad size / qty / options
  } catch (e) {
    if (e instanceof QuoteConfigError) redirect(`${returnTo}?error=${encodeURIComponent(e.message)}`);
    throw e;
  }

  const { data: product } = await supabase.from("products").select("name, bleed_mm").eq("id", cfg.productId).single();
  const { data: tpl } = await supabase
    .from("templates")
    .select("id, width_mm, height_mm, print_area, placeholders")
    .eq("product_id", cfg.productId)
    .order("is_default", { ascending: false })
    .limit(1)
    .single();
  if (!product || !tpl) redirect(returnTo);

  const doc = buildDocFromTemplate(tpl, cfg.widthMm, cfg.heightMm, Number(product.bleed_mm));
  const { data: design, error } = await supabase
    .from("designs")
    .insert({
      user_id: user.id,
      product_id: cfg.productId,
      template_id: tpl.id,
      name: product.name,
      config: cfg,
      design_doc: doc,
    })
    .select("id")
    .single();
  if (error || !design) throw new Error(error?.message ?? "Could not create design");

  redirect(`/design/${design.id}`);
}
