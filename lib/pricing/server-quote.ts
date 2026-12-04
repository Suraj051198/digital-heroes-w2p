import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PricingError, quote, type OptionModifier, type QuantityTier, type QuoteResult } from "./engine";

export interface QuoteConfig {
  productId: string;
  widthMm: number;
  heightMm: number;
  quantity: number;
  /** option group key -> option_values.id */
  options: Record<string, string>;
}

export class QuoteConfigError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

/**
 * The one place a price is computed on the server. Used by /api/price and by
 * checkout, so a tampered client price can never be charged.
 */
export async function quoteForConfig(supabase: SupabaseClient, input: QuoteConfig) {
  const [{ data: product }, { data: groups }, { data: tiers }, { data: vat }] = await Promise.all([
    supabase.from("products").select("*").eq("id", input.productId).eq("is_active", true).single(),
    supabase
      .from("option_groups")
      .select("key, label, required, option_values(id, label, modifier_type, modifier_value)")
      .eq("product_id", input.productId),
    supabase.from("quantity_tiers").select("product_id, min_qty, discount_pct"),
    supabase.from("app_settings").select("value").eq("key", "vat_rate_pct").single(),
  ]);
  if (!product) throw new QuoteConfigError("Product not found", 404);

  const modifiers: OptionModifier[] = [];
  for (const g of groups ?? []) {
    const values = (g.option_values ?? []) as {
      id: string;
      label: string;
      modifier_type: "multiplier" | "flat";
      modifier_value: number;
    }[];
    const value = values.find((v) => v.id === input.options[g.key]);
    if (!value) {
      if (g.required) throw new QuoteConfigError(`Choose a ${String(g.label).toLowerCase()}.`, 422);
      continue;
    }
    modifiers.push({
      groupKey: g.key,
      label: value.label,
      modifierType: value.modifier_type,
      modifierValue: Number(value.modifier_value),
    });
  }

  let result: QuoteResult;
  try {
    result = quote({
      product: {
        id: product.id,
        pricingModel: product.pricing_model,
        basePricePaise: product.base_price_paise,
        pricePerCm2Paise: Number(product.price_per_cm2_paise),
        minWidthMm: product.min_width_mm,
        maxWidthMm: product.max_width_mm,
        minHeightMm: product.min_height_mm,
        maxHeightMm: product.max_height_mm,
        minQty: product.min_qty,
      },
      options: modifiers,
      widthMm: input.widthMm,
      heightMm: input.heightMm,
      quantity: input.quantity,
      tiers: (tiers ?? []).map<QuantityTier>((t) => ({
        productId: t.product_id,
        minQty: t.min_qty,
        discountPct: Number(t.discount_pct),
      })),
      vatRatePct: Number(vat?.value ?? 18),
    });
  } catch (e) {
    if (e instanceof PricingError) throw new QuoteConfigError(e.message, 422);
    throw e;
  }
  return { product, quote: result };
}
