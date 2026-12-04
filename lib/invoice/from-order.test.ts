import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { toXeroInvoice } from "@/lib/accounting/xero";
import { quote, type QuoteInput } from "@/lib/pricing/engine";
import { loadFont } from "@/lib/print/fonts";
import { invoiceFromOrder, type InvoiceOrder } from "./from-order";
import { renderInvoicePdf } from "./render";

/**
 * Invoice totals must equal the pricing engine's quote, to the paisa: the
 * order stores the server quote at checkout and the invoice reads it back.
 */

const globalTiers = [
  { productId: null, minQty: 100, discountPct: 10 },
  { productId: null, minQty: 250, discountPct: 15 },
  { productId: null, minQty: 500, discountPct: 20 },
];
const labels = { id: "labels", pricingModel: "area" as const, basePricePaise: 200, pricePerCm2Paise: 8, minWidthMm: 20, maxWidthMm: 300, minHeightMm: 20, maxHeightMm: 300, minQty: 10 };
const bibs = { id: "bibs", pricingModel: "area" as const, basePricePaise: 1500, pricePerCm2Paise: 5, minWidthMm: 100, maxWidthMm: 300, minHeightMm: 100, maxHeightMm: 250, minQty: 20 };
const trophy = { id: "trophy", pricingModel: "unit" as const, basePricePaise: 89900, pricePerCm2Paise: 0, minWidthMm: 80, maxWidthMm: 200, minHeightMm: 150, maxHeightMm: 250, minQty: 1 };

const cases: [string, QuoteInput][] = [
  ["labels ×99 (no discount)", { product: labels, options: [], widthMm: 50, heightMm: 50, quantity: 99, tiers: globalTiers, vatRatePct: 18 }],
  ["labels ×100 (10% off)", { product: labels, options: [{ groupKey: "material", label: "Chrome", modifierType: "multiplier", modifierValue: 1.6 }], widthMm: 73, heightMm: 41, quantity: 100, tiers: globalTiers, vatRatePct: 18 }],
  ["bibs ×333 (15% off, synthetic)", { product: bibs, options: [{ groupKey: "material", label: "Waterproof", modifierType: "multiplier", modifierValue: 1.25 }], widthMm: 210, heightMm: 148, quantity: 333, tiers: globalTiers, vatRatePct: 18 }],
  ["trophy ×12 (own tiers, flat adders)", { product: trophy, options: [{ groupKey: "height", label: "250 mm", modifierType: "flat", modifierValue: 60000 }, { groupKey: "print", label: "Full colour", modifierType: "flat", modifierValue: 15000 }], widthMm: 120, heightMm: 200, quantity: 12, tiers: [...globalTiers, { productId: "trophy", minQty: 10, discountPct: 5 }], vatRatePct: 18 }],
];

/** The order + line exactly as lib/orders/checkout.ts stores them from a quote. */
function orderFrom(q: ReturnType<typeof quote>, name: string): InvoiceOrder {
  return {
    order_number: "DH-001042",
    payment_status: "paid",
    currency: "INR",
    subtotal_paise: q.subtotalPaise,
    discount_paise: q.discountPaise,
    vat_paise: q.vatIncludedPaise,
    total_paise: q.totalPaise,
    paid_at: "2026-12-04T10:00:00Z",
    created_at: "2026-12-04T09:58:00Z",
    order_items: [{ quantity: q.quantity, unit_price_paise: q.unitPricePaise, line_total_paise: q.totalPaise, config: { widthMm: 50, heightMm: 50 }, products: { name } }],
  };
}

describe("invoice totals = pricing engine", () => {
  for (const [name, input] of cases) {
    it(name, () => {
      const q = quote(input);
      const inv = invoiceFromOrder(orderFrom(q, name), { full_name: "Asha Patil", email: "asha@example.com" }, new Map(), 18);

      expect(inv.subtotalPaise).toBe(q.subtotalPaise);
      expect(inv.discountPaise).toBe(q.discountPaise);
      expect(inv.totalPaise).toBe(q.totalPaise);
      expect(inv.vatPaise).toBe(q.vatIncludedPaise);
      // the invoice's own arithmetic adds up
      expect(inv.subtotalPaise - inv.discountPaise).toBe(inv.totalPaise);
      expect(inv.lines[0].unitPaise * inv.lines[0].quantity).toBe(inv.subtotalPaise);
      expect(inv.lines[0].amountPaise).toBe(inv.totalPaise);
      // GST is the 18/118 share of a GST-inclusive total, rounded to the paisa
      expect(inv.vatPaise).toBe(Math.round((inv.totalPaise * 18) / 118));
      expect(inv.totalPaise - inv.vatPaise).toBe(q.netOfVatPaise);
    });
  }

  it("the Xero export reproduces the same total (within 1 paisa of rounding)", () => {
    const q = quote(cases[2][1]);
    const line = toXeroInvoice({
      orderNumber: "DH-001042",
      paidAt: "2026-12-04T10:00:00Z",
      currency: "INR",
      customerName: "Asha",
      customerEmail: "asha@example.com",
      totalPaise: q.totalPaise,
      vatPaise: q.vatIncludedPaise,
      lines: [{ description: "Bibs", quantity: q.quantity, unitPaise: q.unitPricePaise, discountPct: q.discountPct, division: "Race" }],
    }).LineItems[0];
    const xeroTotalPaise = Math.round(line.UnitAmount * 100 * line.Quantity * (1 - line.DiscountRate / 100));
    expect(Math.abs(xeroTotalPaise - q.totalPaise)).toBeLessThanOrEqual(1);
  });

  it("renders the invoice PDF from those figures", async () => {
    const q = quote(cases[1][1]);
    const bytes = await renderInvoicePdf(invoiceFromOrder(orderFrom(q, "Custom Labels"), { email: "a@b.c" }, new Map(), 18), {
      regular: await loadFont("Inter-Regular"),
      bold: await loadFont("Inter-Bold"),
      display: await loadFont("Oswald-Bold"),
    });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });
});
