import { describe, expect, it } from "vitest";
import { PricingError, quote, type PricedProduct, type QuantityTier } from "./engine";

const labels: PricedProduct = {
  id: "labels",
  pricingModel: "area",
  basePricePaise: 200,
  pricePerCm2Paise: 8,
  minWidthMm: 20,
  maxWidthMm: 300,
  minHeightMm: 20,
  maxHeightMm: 300,
  minQty: 10,
};

const trophy: PricedProduct = { ...labels, id: "trophy", pricingModel: "unit", basePricePaise: 89900, pricePerCm2Paise: 0, minQty: 1 };

const tiers: QuantityTier[] = [
  { productId: null, minQty: 100, discountPct: 10 },
  { productId: null, minQty: 250, discountPct: 15 },
  { productId: null, minQty: 500, discountPct: 20 },
  { productId: "trophy", minQty: 10, discountPct: 5 },
];

const base = { options: [], widthMm: 50, heightMm: 50, tiers, vatRatePct: 18 };

describe("pricing engine", () => {
  it("prices a 50x50 mm label from area", () => {
    const r = quote({ ...base, product: labels, quantity: 10 });
    expect(r.areaCm2).toBe(25);
    expect(r.unitPricePaise).toBe(400); // 200 + 25 * 8
    expect(r.totalPaise).toBe(4000);
  });

  it("applies no discount at 99 and 10% at exactly 100", () => {
    expect(quote({ ...base, product: labels, quantity: 99 }).discountPct).toBe(0);
    const r = quote({ ...base, product: labels, quantity: 100 });
    expect(r.discountPct).toBe(10);
    expect(r.subtotalPaise).toBe(40000);
    expect(r.discountPaise).toBe(4000);
    expect(r.totalPaise).toBe(36000);
  });

  it("shows the next tier hint", () => {
    const r = quote({ ...base, product: labels, quantity: 80 });
    expect(r.nextTier).toEqual({ minQty: 100, discountPct: 10, unitsToGo: 20 });
    expect(quote({ ...base, product: labels, quantity: 600 }).nextTier).toBeNull();
  });

  it("combines multiplier and flat options", () => {
    const r = quote({
      ...base,
      product: labels,
      quantity: 10,
      options: [
        { groupKey: "material", label: "Chrome", modifierType: "multiplier", modifierValue: 1.6 },
        { groupKey: "finish", label: "Matte", modifierType: "flat", modifierValue: 50 },
      ],
    });
    expect(r.unitPricePaise).toBe(690); // 400 * 1.6 + 50
  });

  it("extracts VAT from an inclusive total", () => {
    const r = quote({ ...base, product: labels, quantity: 10 });
    expect(r.vatIncludedPaise).toBe(610); // 4000 * 18 / 118
    expect(r.netOfVatPaise + r.vatIncludedPaise).toBe(r.totalPaise);
  });

  it("ignores size for unit-priced products and uses product-specific tiers", () => {
    const r = quote({ ...base, product: trophy, quantity: 10, widthMm: 9999, heightMm: 9999 });
    expect(r.areaCm2).toBe(0);
    expect(r.discountPct).toBe(5);
  });

  it("rejects bad input", () => {
    expect(() => quote({ ...base, product: labels, quantity: 0 })).toThrow(PricingError);
    expect(() => quote({ ...base, product: labels, quantity: 2.5 })).toThrow(PricingError);
    expect(() => quote({ ...base, product: labels, quantity: 5 })).toThrow(/Minimum order/);
    expect(() => quote({ ...base, product: labels, quantity: 10, widthMm: 400 })).toThrow(/Size must be/);
  });
});
