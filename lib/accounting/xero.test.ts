import { describe, expect, it } from "vitest";
import { toXeroInvoice, xeroCsv, type AccountingOrder } from "./xero";

const order: AccountingOrder = {
  orderNumber: "DH-001001",
  paidAt: "2026-12-04T10:30:00Z",
  currency: "INR",
  customerName: "Asha Patil",
  customerEmail: "asha@example.com",
  company: "=HYPERLINK(\"x\")",
  totalPaise: 224100,
  vatPaise: 34185,
  lines: [{ description: "Race Bibs, 210 × 148 mm, Tyvek", quantity: 120, unitPaise: 2075, discountPct: 10, division: "Race & Event Numbers" }],
};

describe("Xero export", () => {
  it("maps an order to a Xero API invoice (GST inclusive)", () => {
    const inv = toXeroInvoice(order);
    expect(inv).toMatchObject({ Type: "ACCREC", InvoiceNumber: "INV-DH-001001", LineAmountTypes: "Inclusive", Date: "2026-12-04", CurrencyCode: "INR" });
    expect(inv.LineItems[0]).toMatchObject({ Quantity: 120, UnitAmount: 20.75, DiscountRate: 10, AccountCode: "200" });
  });

  it("writes Xero's CSV import template, safe for spreadsheets", () => {
    const csv = xeroCsv([order]);
    const [header, row] = csv.trim().split("\r\n");
    expect(header.startsWith("*ContactName,EmailAddress,*InvoiceNumber")).toBe(true);
    expect(row).toContain("04/12/2026");
    expect(row).toContain("2241.00");
    expect(row).toContain('"Race Bibs, 210 × 148 mm, Tyvek"');
    // formula injection neutralised and quotes escaped
    expect(row.startsWith(`"'=HYPERLINK(""x"")"`)).toBe(true);
  });
});
