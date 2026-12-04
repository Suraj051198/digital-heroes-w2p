import { describe, expect, it } from "vitest";
import { quoteForConfig } from "@/lib/pricing/server-quote";
import { fakeSupabase } from "@/lib/test/fake-supabase";
import { reorderQuoteConfig } from "./reorder";

/**
 * Reorder: the new order is priced at TODAY's catalogue prices. The old line
 * carries a quote snapshot from when it was bought; it must never be reused.
 */

function catalogue(basePricePaise: number, ratePerCm2: number, tiers = [{ product_id: null, min_qty: 100, discount_pct: 10 }]) {
  return fakeSupabase({
    products: [
      { id: "p-labels", name: "Custom Labels", is_active: true, pricing_model: "area", base_price_paise: basePricePaise, price_per_cm2_paise: ratePerCm2, min_width_mm: 20, max_width_mm: 300, min_height_mm: 20, max_height_mm: 300, min_qty: 10 },
    ],
    option_groups: [
      { product_id: "p-labels", key: "material", label: "Material", required: true, option_values: [{ id: "v-vinyl", label: "White vinyl", modifier_type: "multiplier", modifier_value: 1 }] },
    ],
    quantity_tiers: tiers,
    app_settings: [{ key: "vat_rate_pct", value: 18 }],
  }).client;
}

// bought when labels were ₹2 + 8 paise/cm²: 50×50 mm = ₹4.00 each, 100 pcs, 10% off
const pastLine = {
  product_id: "p-labels",
  quantity: 100,
  config: {
    productId: "p-labels",
    widthMm: 50,
    heightMm: 50,
    quantity: 100,
    options: { material: "v-vinyl" },
    productName: "Custom Labels",
    quote: { unitPricePaise: 400, subtotalPaise: 40000, discountPct: 10, discountPaise: 4000, totalPaise: 36000, vatIncludedPaise: 5492 },
  },
};

describe("reorder pricing", () => {
  it("keeps size, options and quantity but drops the old price", () => {
    const cfg = reorderQuoteConfig(pastLine);
    expect(cfg).toEqual({ productId: "p-labels", widthMm: 50, heightMm: 50, quantity: 100, options: { material: "v-vinyl" } });
    expect(cfg).not.toHaveProperty("quote");
    expect(cfg).not.toHaveProperty("productName");
  });

  it("charges today's price when the catalogue price went up", async () => {
    // now ₹3 + 10 paise/cm² → 300 + 25 × 10 = ₹5.50 each
    const { quote } = await quoteForConfig(catalogue(300, 10), reorderQuoteConfig(pastLine));
    expect(quote.unitPricePaise).toBe(550);
    expect(quote.subtotalPaise).toBe(55000);
    expect(quote.discountPaise).toBe(5500);
    expect(quote.totalPaise).toBe(49500);
    expect(quote.totalPaise).not.toBe(pastLine.config.quote.totalPaise);
  });

  it("matches the original total when prices are unchanged", async () => {
    const { quote } = await quoteForConfig(catalogue(200, 8), reorderQuoteConfig(pastLine));
    expect(quote.totalPaise).toBe(36000);
  });

  it("applies today's volume tiers, not the ones in force before", async () => {
    const { quote } = await quoteForConfig(catalogue(200, 8, [{ product_id: null, min_qty: 100, discount_pct: 20 }]), reorderQuoteConfig(pastLine));
    expect(quote.discountPct).toBe(20);
    expect(quote.totalPaise).toBe(32000);
  });

  it("refuses a reorder of a product that has been switched off", async () => {
    const db = catalogue(200, 8);
    await db.from("products").update({ is_active: false }).eq("id", "p-labels");
    await expect(quoteForConfig(db, reorderQuoteConfig(pastLine))).rejects.toThrow(/Product not found/);
  });

  it("keeps the CSV attachment on a race-bib reorder", () => {
    const cfg = reorderQuoteConfig({ product_id: "p-bibs", quantity: 120, config: { widthMm: 210, heightMm: 148, options: {}, csv: { path: "u/csv/a.csv", rows: 120 } } });
    expect(cfg.csv).toEqual({ path: "u/csv/a.csv", rows: 120 });
    expect(cfg.quantity).toBe(120);
  });
});
