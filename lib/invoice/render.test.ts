import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { configSummary } from "@/lib/catalogue/describe";
import { loadFont } from "@/lib/print/fonts";
import { invoiceNumber, renderInvoicePdf } from "./render";

describe("invoice", () => {
  it("renders a one-page GST-inclusive PDF", async () => {
    const bytes = await renderInvoicePdf(
      {
        orderNumber: "DH-001001",
        invoiceDate: new Date("2026-12-04T10:00:00Z"),
        paymentStatus: "paid",
        seller: { name: "Digital Heroes", lines: ["digitalheroes.co.in"] },
        billTo: { name: "Asha Patil", email: "asha@example.com", company: "Pune Runners", phone: null },
        lines: [{ description: "Race Bibs", detail: "210 × 148 mm · Tyvek · 120 pcs · CSV 120 rows", quantity: 120, unitPaise: 2075, amountPaise: 224100 }],
        subtotalPaise: 249000,
        discountPaise: 24900,
        totalPaise: 224100,
        vatPaise: 34185,
        vatRatePct: 18,
        currency: "INR",
      },
      { regular: await loadFont("Inter-Regular"), bold: await loadFont("Inter-Bold"), display: await loadFont("Oswald-Bold") },
    );
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getTitle()).toBe("Invoice INV-DH-001001");
    expect(invoiceNumber("DH-001001")).toBe("INV-DH-001001");
  });

  it("summarises a configuration with option labels", () => {
    const labels = new Map([["v1", "White vinyl"], ["v2", "Gloss"]]);
    expect(configSummary({ widthMm: 50, heightMm: 40, quantity: 100, options: { material: "v1", finish: "v2" } }, labels)).toBe(
      "50 × 40 mm · White vinyl · Gloss · 100 pcs",
    );
  });
});
