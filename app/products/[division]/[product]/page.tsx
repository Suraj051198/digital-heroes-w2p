import Link from "next/link";
import { notFound } from "next/navigation";
import SiteHeader from "@/components/SiteHeader";
import Configurator, { type ConfigProduct, type ConfigGroup } from "@/components/Configurator";
import { createClient } from "@/lib/supabase/server";

export default async function ProductPage({ params }: { params: Promise<{ division: string; product: string }> }) {
  const { division, product: slug } = await params;
  const supabase = await createClient();

  const { data: p } = await supabase.from("products").select("*").eq("slug", slug).eq("is_active", true).single();
  if (!p) notFound();

  const [{ data: groups }, { data: tiers }, { data: vat }, { data: d }] = await Promise.all([
    supabase
      .from("option_groups")
      .select("key, label, required, sort_order, option_values(id, label, modifier_type, modifier_value, is_default, sort_order)")
      .eq("product_id", p.id)
      .order("sort_order"),
    supabase.from("quantity_tiers").select("product_id, min_qty, discount_pct"),
    supabase.from("app_settings").select("value").eq("key", "vat_rate_pct").single(),
    supabase.from("divisions").select("name").eq("slug", division).single(),
  ]);

  const product: ConfigProduct = {
    id: p.id,
    slug: p.slug,
    name: p.name,
    description: p.description ?? "",
    pricingModel: p.pricing_model,
    basePricePaise: p.base_price_paise,
    pricePerCm2Paise: Number(p.price_per_cm2_paise),
    minWidthMm: p.min_width_mm,
    maxWidthMm: p.max_width_mm,
    minHeightMm: p.min_height_mm,
    maxHeightMm: p.max_height_mm,
    defaultWidthMm: p.default_width_mm,
    defaultHeightMm: p.default_height_mm,
    minQty: p.min_qty,
  };

  const cfgGroups: ConfigGroup[] = (groups ?? []).map((g) => ({
    key: g.key,
    label: g.label,
    required: g.required,
    values: [...(g.option_values ?? [])]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((v) => ({
        id: v.id,
        label: v.label,
        modifierType: v.modifier_type,
        modifierValue: Number(v.modifier_value),
        isDefault: v.is_default,
      })),
  }));

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
        <Link href={`/products/${division}`} className="text-sm text-steel hover:text-ink">
          ← {d?.name ?? "Back"}
        </Link>
        <Configurator
          product={product}
          groups={cfgGroups}
          tiers={(tiers ?? []).map((t) => ({
            productId: t.product_id,
            minQty: t.min_qty,
            discountPct: Number(t.discount_pct),
          }))}
          vatRatePct={Number(vat?.value ?? 18)}
        />
      </main>
    </>
  );
}
