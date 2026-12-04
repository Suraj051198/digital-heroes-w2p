import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatPaise } from "@/lib/utils/money";

/**
 * GST-inclusive tax invoice / receipt as a PDF, rendered on request from the
 * order record (deterministic, so nothing needs storing). Same bundled fonts
 * as the print engine.
 */

export interface InvoiceData {
  orderNumber: string;
  invoiceDate: Date;
  paymentStatus: string;
  seller: { name: string; lines: string[] };
  billTo: { name: string; email: string; company?: string | null; phone?: string | null };
  lines: { description: string; detail: string; quantity: number; unitPaise: number; amountPaise: number }[];
  subtotalPaise: number;
  discountPaise: number;
  totalPaise: number;
  vatPaise: number;
  vatRatePct: number;
  currency: string;
}

export interface InvoiceFonts {
  regular: Uint8Array;
  bold: Uint8Array;
  display: Uint8Array;
}

const INK = rgb(0.08, 0.08, 0.08);
const STEEL = rgb(0.42, 0.42, 0.42);
const ACCENT = rgb(1, 0.353, 0.122);
const LINE = rgb(0.87, 0.86, 0.83);

export function invoiceNumber(orderNumber: string) {
  return `INV-${orderNumber}`;
}

export async function renderInvoicePdf(d: InvoiceData, fonts: InvoiceFonts): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(`Invoice ${invoiceNumber(d.orderNumber)}`);
  pdf.setProducer("Digital Heroes W2P");
  const regular = await pdf.embedFont(fonts.regular);
  const bold = await pdf.embedFont(fonts.bold);
  const display = await pdf.embedFont(fonts.display, { subset: true });

  const page = pdf.addPage([595.28, 841.89]); // A4
  const M = 48;
  const W = page.getWidth() - 2 * M;
  let y = page.getHeight() - M;

  const text = (s: string, x: number, yy: number, f: PDFFont, size: number, color = INK) =>
    page.drawText(s, { x, y: yy, size, font: f, color });
  const right = (s: string, xr: number, yy: number, f: PDFFont, size: number, color = INK) =>
    text(s, xr - f.widthOfTextAtSize(s, size), yy, f, size, color);

  // header
  page.drawRectangle({ x: M, y: y - 4, width: 28, height: 4, color: ACCENT });
  text("DIGITAL HEROES", M, y - 30, display, 22);
  right("TAX INVOICE / RECEIPT", M + W, y - 22, bold, 10, STEEL);
  right(invoiceNumber(d.orderNumber), M + W, y - 38, bold, 14);
  y -= 70;

  // meta + parties
  const col2 = M + W / 2;
  text("FROM", M, y, bold, 8, STEEL);
  text("BILL TO", col2, y, bold, 8, STEEL);
  y -= 14;
  const from = [d.seller.name, ...d.seller.lines];
  const to = [d.billTo.name || d.billTo.email, d.billTo.company ?? "", d.billTo.email, d.billTo.phone ?? ""].filter(Boolean);
  for (let i = 0; i < Math.max(from.length, to.length); i++) {
    if (from[i]) text(from[i], M, y, i === 0 ? bold : regular, 10);
    if (to[i]) text(to[i], col2, y, i === 0 ? bold : regular, 10);
    y -= 14;
  }
  y -= 10;
  const meta: [string, string][] = [
    ["Order", d.orderNumber],
    ["Invoice date", d.invoiceDate.toLocaleDateString("en-IN", { dateStyle: "medium" })],
    ["Payment", d.paymentStatus === "paid" ? "Paid (card, Stripe)" : d.paymentStatus],
    ["Currency", d.currency],
  ];
  meta.forEach(([k, v], i) => {
    const x = M + (i * W) / 4;
    text(k.toUpperCase(), x, y, bold, 7, STEEL);
    text(v, x, y - 13, regular, 10);
  });
  y -= 40;

  // line items
  const cQty = M + W * 0.62;
  const cUnit = M + W * 0.8;
  const cAmt = M + W;
  hr(page, M, W, y + 6);
  text("DESCRIPTION", M, y - 8, bold, 7, STEEL);
  right("QTY", cQty, y - 8, bold, 7, STEEL);
  right("UNIT", cUnit, y - 8, bold, 7, STEEL);
  right("AMOUNT", cAmt, y - 8, bold, 7, STEEL);
  y -= 18;
  hr(page, M, W, y);
  y -= 16;
  for (const l of d.lines) {
    text(l.description, M, y, bold, 10);
    right(String(l.quantity), cQty, y, regular, 10);
    right(formatPaise(l.unitPaise), cUnit, y, regular, 10);
    right(formatPaise(l.amountPaise), cAmt, y, regular, 10);
    y -= 13;
    for (const w of wrap(l.detail, regular, 9, W * 0.55)) {
      text(w, M, y, regular, 9, STEEL);
      y -= 12;
    }
    y -= 8;
    hr(page, M, W, y + 4);
    y -= 10;
  }

  // totals (prices are GST inclusive)
  const taxable = d.totalPaise - d.vatPaise;
  const rows: [string, string, boolean][] = [
    ["Subtotal", formatPaise(d.subtotalPaise), false],
    ...(d.discountPaise > 0 ? ([["Volume discount", `−${formatPaise(d.discountPaise)}`, false]] as [string, string, boolean][]) : []),
    ["Taxable value", formatPaise(taxable), false],
    [`GST @ ${d.vatRatePct}% (included)`, formatPaise(d.vatPaise), false],
    ["Total paid", formatPaise(d.totalPaise), true],
  ];
  for (const [k, v, strong] of rows) {
    if (strong) {
      hr(page, cQty - 60, cAmt - cQty + 60, y + 10);
      y -= 4;
    }
    right(k, cUnit, y, strong ? bold : regular, strong ? 12 : 10, strong ? INK : STEEL);
    right(v, cAmt, y, strong ? bold : regular, strong ? 12 : 10);
    y -= strong ? 20 : 15;
  }

  // footer
  text("All prices include GST. Thank you for printing with Digital Heroes.", M, M + 14, regular, 8, STEEL);
  text(`Generated ${new Date().toISOString().slice(0, 10)} from order ${d.orderNumber}.`, M, M, regular, 8, STEEL);

  return pdf.save();
}

function hr(page: PDFPage, x: number, w: number, y: number) {
  page.drawLine({ start: { x, y }, end: { x: x + w, y }, thickness: 0.6, color: LINE });
}

function wrap(s: string, font: PDFFont, size: number, max: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of s.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > max && line) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}
