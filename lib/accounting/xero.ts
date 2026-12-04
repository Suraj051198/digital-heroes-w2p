/**
 * Accounting-ready export in Xero's shape. Two views of the same mapping:
 *  - toXeroInvoice(): the Xero Accounting API Invoice object (the future
 *    "switch on" path: POST /api.xro/2.0/Invoices with this body)
 *  - xeroCsv(): Xero's Sales Invoice CSV import template, usable today
 * Prices on this platform are GST inclusive, so LineAmountTypes = Inclusive.
 * Money leaves as rupees with 2 decimals; inside the app it is integer paise.
 */

export interface AccountingOrder {
  orderNumber: string;
  paidAt: string; // ISO
  currency: string;
  customerName: string;
  customerEmail: string;
  company?: string | null;
  totalPaise: number;
  vatPaise: number;
  lines: {
    description: string;
    quantity: number;
    unitPaise: number; // before discount, GST inclusive
    discountPct: number;
    division: string;
  }[];
}

export interface XeroOptions {
  salesAccountCode: string; // e.g. "200" Sales
  taxType: string; // e.g. "OUTPUT" / your org's 18% GST rate code
}

export const DEFAULT_XERO: XeroOptions = { salesAccountCode: "200", taxType: "OUTPUT" };

const rupees = (paise: number) => (paise / 100).toFixed(2);

/** Xero wants dates as yyyy-mm-dd in the API and dd/mm/yyyy in the CSV import. */
function dmy(iso: string) {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

export function toXeroInvoice(o: AccountingOrder, opt: XeroOptions = DEFAULT_XERO) {
  const date = o.paidAt.slice(0, 10);
  return {
    Type: "ACCREC",
    Contact: { Name: o.company || o.customerName || o.customerEmail, EmailAddress: o.customerEmail },
    InvoiceNumber: `INV-${o.orderNumber}`,
    Reference: o.orderNumber,
    Date: date,
    DueDate: date, // paid up front by card
    CurrencyCode: o.currency,
    LineAmountTypes: "Inclusive",
    Status: "AUTHORISED",
    LineItems: o.lines.map((l) => ({
      Description: l.description,
      Quantity: l.quantity,
      UnitAmount: Number(rupees(l.unitPaise)),
      DiscountRate: l.discountPct,
      AccountCode: opt.salesAccountCode,
      TaxType: opt.taxType,
      Tracking: [{ Name: "Division", Option: l.division }],
    })),
  };
}

export const XERO_CSV_HEADERS = [
  "*ContactName",
  "EmailAddress",
  "*InvoiceNumber",
  "Reference",
  "*InvoiceDate",
  "*DueDate",
  "Total",
  "*Description",
  "*Quantity",
  "*UnitAmount",
  "Discount",
  "*AccountCode",
  "*TaxType",
  "TaxAmount",
  "TrackingName1",
  "TrackingOption1",
  "Currency",
] as const;

const cell = (v: string | number) => {
  const s = String(v);
  // quote when needed; neutralise spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function xeroCsv(orders: AccountingOrder[], opt: XeroOptions = DEFAULT_XERO): string {
  const rows: (string | number)[][] = [];
  for (const o of orders) {
    const contact = o.company || o.customerName || o.customerEmail;
    o.lines.forEach((l, i) => {
      rows.push([
        contact,
        o.customerEmail,
        `INV-${o.orderNumber}`,
        o.orderNumber,
        dmy(o.paidAt),
        dmy(o.paidAt),
        i === 0 ? rupees(o.totalPaise) : "",
        l.description,
        l.quantity,
        rupees(l.unitPaise),
        l.discountPct || "",
        opt.salesAccountCode,
        opt.taxType,
        i === 0 ? rupees(o.vatPaise) : "",
        "Division",
        l.division,
        o.currency,
      ]);
    });
  }
  return [XERO_CSV_HEADERS.join(","), ...rows.map((r) => r.map(cell).join(","))].join("\r\n") + "\r\n";
}
