/**
 * PRD naming convention: OrderID_ProductType_Date_Output, grouped per order.
 * e.g. production/DH-001001/DH-001001_RaceBibs_20261204_PDF.pdf
 */

const toPascal = (s: string) =>
  s
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase())
    .join("");

export function yyyymmdd(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}`;
}

export type OutputKind = "PDF" | "PNG" | "ZIP";

export function printFileName(opts: {
  orderNumber: string;
  productType: string;
  date: Date;
  output: OutputKind;
  rowIndex?: number; // 1-based, for CSV merge
  /** extra tag after the output, e.g. "all-rows" or "part-1-of-5" */
  qualifier?: string;
}): string {
  const row = opts.rowIndex ? `_row-${String(opts.rowIndex).padStart(3, "0")}` : "";
  const tag = opts.qualifier ? `_${opts.qualifier.replace(/[^a-zA-Z0-9-]/g, "")}` : "";
  const ext = opts.output.toLowerCase();
  return `${opts.orderNumber}_${toPascal(opts.productType)}_${yyyymmdd(opts.date)}_${opts.output}${row}${tag}.${ext}`;
}

export function productionPath(orderNumber: string, fileName: string): string {
  return `${orderNumber}/${fileName}`;
}
