/**
 * Pricing engine — pure, shared by the configurator (instant display)
 * and the server (/api/price, checkout), which is the source of truth.
 * All money is integer paise. Sizes are millimetres.
 */

export type PricingModel = "area" | "unit";

export interface PricedProduct {
  id: string;
  pricingModel: PricingModel;
  basePricePaise: number;
  pricePerCm2Paise: number;
  minWidthMm: number;
  maxWidthMm: number;
  minHeightMm: number;
  maxHeightMm: number;
  minQty: number;
}

export interface OptionModifier {
  groupKey: string;
  label: string;
  modifierType: "multiplier" | "flat";
  /** multiplier (e.g. 1.15) or flat paise added per unit */
  modifierValue: number;
}

export interface QuantityTier {
  productId: string | null; // null = global tier
  minQty: number;
  discountPct: number;
}

export interface QuoteInput {
  product: PricedProduct;
  options: OptionModifier[];
  widthMm: number;
  heightMm: number;
  quantity: number;
  tiers: QuantityTier[];
  vatRatePct: number;
}

export interface QuoteResult {
  areaCm2: number;
  unitPricePaise: number;
  quantity: number;
  subtotalPaise: number;
  discountPct: number;
  discountPaise: number;
  /** what the customer pays — VAT/GST inclusive */
  totalPaise: number;
  vatIncludedPaise: number;
  netOfVatPaise: number;
  /** effective per-unit price after discount */
  effectiveUnitPaise: number;
  nextTier: { minQty: number; discountPct: number; unitsToGo: number } | null;
}

export class PricingError extends Error {
  constructor(
    public readonly code:
      | "INVALID_QUANTITY"
      | "BELOW_MIN_QTY"
      | "INVALID_SIZE"
      | "SIZE_OUT_OF_RANGE"
      | "INVALID_OPTION",
    message: string,
  ) {
    super(message);
    this.name = "PricingError";
  }
}

/** Product-specific tiers win; otherwise global tiers apply. Sorted by minQty asc. */
export function selectTiers(tiers: QuantityTier[], productId: string): QuantityTier[] {
  const own = tiers.filter((t) => t.productId === productId);
  const chosen = own.length > 0 ? own : tiers.filter((t) => t.productId === null);
  return [...chosen].sort((a, b) => a.minQty - b.minQty);
}

export function discountFor(tiers: QuantityTier[], quantity: number): number {
  let pct = 0;
  for (const t of tiers) if (quantity >= t.minQty) pct = t.discountPct;
  return pct;
}

export function quote(input: QuoteInput): QuoteResult {
  const { product, options, widthMm, heightMm, quantity, vatRatePct } = input;

  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new PricingError("INVALID_QUANTITY", "Quantity must be a whole number above zero.");
  }
  if (quantity < product.minQty) {
    throw new PricingError("BELOW_MIN_QTY", `Minimum order is ${product.minQty} units.`);
  }

  let areaCm2 = 0;
  if (product.pricingModel === "area") {
    if (!Number.isFinite(widthMm) || !Number.isFinite(heightMm) || widthMm <= 0 || heightMm <= 0) {
      throw new PricingError("INVALID_SIZE", "Width and height must be positive numbers.");
    }
    if (
      widthMm < product.minWidthMm ||
      widthMm > product.maxWidthMm ||
      heightMm < product.minHeightMm ||
      heightMm > product.maxHeightMm
    ) {
      throw new PricingError(
        "SIZE_OUT_OF_RANGE",
        `Size must be ${product.minWidthMm}–${product.maxWidthMm} mm wide and ${product.minHeightMm}–${product.maxHeightMm} mm high.`,
      );
    }
    areaCm2 = (widthMm / 10) * (heightMm / 10);
  }

  let multiplier = 1;
  let flatPaise = 0;
  for (const opt of options) {
    if (!Number.isFinite(opt.modifierValue) || opt.modifierValue < 0) {
      throw new PricingError("INVALID_OPTION", `Option "${opt.label}" has an invalid price modifier.`);
    }
    if (opt.modifierType === "multiplier") multiplier *= opt.modifierValue;
    else flatPaise += opt.modifierValue;
  }

  const raw = (product.basePricePaise + areaCm2 * product.pricePerCm2Paise) * multiplier + flatPaise;
  const unitPricePaise = Math.max(0, Math.round(raw));
  const subtotalPaise = unitPricePaise * quantity;

  const tiers = selectTiers(input.tiers, product.id);
  const discountPct = discountFor(tiers, quantity);
  const discountPaise = Math.round((subtotalPaise * discountPct) / 100);
  const totalPaise = subtotalPaise - discountPaise;
  const vatIncludedPaise = Math.round((totalPaise * vatRatePct) / (100 + vatRatePct));

  const upcoming = tiers.find((t) => t.minQty > quantity && t.discountPct > discountPct);

  return {
    areaCm2: Math.round(areaCm2 * 100) / 100,
    unitPricePaise,
    quantity,
    subtotalPaise,
    discountPct,
    discountPaise,
    totalPaise,
    vatIncludedPaise,
    netOfVatPaise: totalPaise - vatIncludedPaise,
    effectiveUnitPaise: Math.round(totalPaise / quantity),
    nextTier: upcoming
      ? { minQty: upcoming.minQty, discountPct: upcoming.discountPct, unitsToGo: upcoming.minQty - quantity }
      : null,
  };
}
