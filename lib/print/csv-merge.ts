import JSZip from "jszip";
import Papa from "papaparse";
import type { DesignDoc } from "@/lib/design/schema";
import { printFileName } from "./naming";
import { renderDesignPages, renderDesignPdf, type RenderDeps } from "./render-pdf";

/**
 * Variable-data merge for race numbers and bulk jobs. CSV headers map to the
 * DesignDoc's placeholderKeys. Runs on the server. Two outputs:
 *  - one multi-page PDF, a page per row (fonts embedded once: small, RIP-friendly)
 *  - one PDF file per row, zipped in parts of ROWS_PER_ZIP so each zip stays
 *    well under the storage upload limit even though Inter is embedded whole
 */

export const ROWS_PER_ZIP = 100;

export interface ParsedCsv {
  rows: Record<string, string>[];
  errors: string[];
}

export function placeholderKeys(doc: DesignDoc): string[] {
  return [
    ...new Set(doc.elements.flatMap((e) => (e.type === "text" && e.placeholderKey ? [e.placeholderKey] : []))),
  ];
}

export function parseVariableCsv(csvText: string, requiredKeys: string[], maxRows: number): ParsedCsv {
  const errors: string[] = [];
  const parsed = Papa.parse<Record<string, string>>(csvText.replace(/^﻿/, "").trim(), {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (h) => h.trim().toLowerCase(),
    transform: (v) => v.trim(),
  });

  for (const e of parsed.errors.slice(0, 5)) errors.push(`Row ${(e.row ?? 0) + 2}: ${e.message}`);

  const headers = parsed.meta.fields ?? [];
  if (requiredKeys.length === 0) errors.push("This design has no variable fields to fill from a CSV.");
  const missing = requiredKeys.filter((k) => !headers.includes(k));
  if (missing.length) errors.push(`Missing column(s): ${missing.join(", ")}. Expected: ${requiredKeys.join(", ")}.`);

  const rows = parsed.data.filter((r) => Object.values(r).some((v) => v !== ""));
  if (rows.length === 0) errors.push("The CSV has no data rows.");
  if (rows.length > maxRows) errors.push(`Too many rows: ${rows.length}. The limit is ${maxRows} per order.`);

  rows.forEach((r, i) => {
    for (const k of requiredKeys) {
      if (!r[k]) errors.push(`Row ${i + 2}: "${k}" is empty.`);
      else if (r[k].length > 100) errors.push(`Row ${i + 2}: "${k}" is longer than 100 characters.`);
    }
  });

  return { rows, errors };
}

export interface Naming {
  orderNumber: string;
  productType: string;
  date: Date;
}

export interface MergedFile {
  rowIndex: number;
  fileName: string;
  bytes: Uint8Array;
  overflowIds: string[];
}

export interface MergeResult {
  files: MergedFile[];
  zip: Uint8Array;
  zipName: string;
}

/** Render `rows` (starting at 1-based `firstRow`) to one PDF each, zipped. */
async function zipRows(doc: DesignDoc, rows: Record<string, string>[], firstRow: number, deps: RenderDeps, naming: Naming) {
  const zip = new JSZip();
  const files: MergedFile[] = [];
  for (let i = 0; i < rows.length; i++) {
    const rowIndex = firstRow + i;
    const { bytes, overflowIds } = await renderDesignPdf(doc, deps, rows[i]);
    const fileName = printFileName({ ...naming, output: "PDF", rowIndex });
    zip.file(fileName, bytes);
    files.push({ rowIndex, fileName, bytes, overflowIds });
  }
  const zipBytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  return { files, zip: zipBytes };
}

/** All rows into one zip. Fine for small jobs and tests; production uses mergeCsvInParts. */
export async function mergeCsv(
  doc: DesignDoc,
  rows: Record<string, string>[],
  deps: RenderDeps,
  naming: Naming,
): Promise<MergeResult> {
  const { files, zip } = await zipRows(doc, rows, 1, deps, naming);
  return { files, zip, zipName: printFileName({ ...naming, output: "ZIP" }) };
}

export interface ZipPart {
  part: number;
  totalParts: number;
  zipName: string;
  zip: Uint8Array;
  firstRow: number;
  lastRow: number;
  /** 1-based rows whose text hit the minimum size and still overflowed */
  overflowRows: number[];
}

/** Yields one zip per ROWS_PER_ZIP rows, so only one part is held in memory at a time. */
export async function* mergeCsvInParts(
  doc: DesignDoc,
  rows: Record<string, string>[],
  deps: RenderDeps,
  naming: Naming,
  rowsPerZip = ROWS_PER_ZIP,
): AsyncGenerator<ZipPart> {
  const totalParts = Math.max(1, Math.ceil(rows.length / rowsPerZip));
  for (let p = 0; p < totalParts; p++) {
    const firstRow = p * rowsPerZip + 1;
    const slice = rows.slice(p * rowsPerZip, (p + 1) * rowsPerZip);
    const { files, zip } = await zipRows(doc, slice, firstRow, deps, naming);
    yield {
      part: p + 1,
      totalParts,
      zipName: printFileName({
        ...naming,
        output: "ZIP",
        qualifier: totalParts > 1 ? `part-${p + 1}-of-${totalParts}` : undefined,
      }),
      zip,
      firstRow,
      lastRow: firstRow + slice.length - 1,
      overflowRows: files.filter((f) => f.overflowIds.length > 0).map((f) => f.rowIndex),
    };
  }
}

/** Every row as a page of one PDF. */
export async function mergeCsvToSinglePdf(doc: DesignDoc, rows: Record<string, string>[], deps: RenderDeps, naming: Naming) {
  const { bytes, pages } = await renderDesignPages(doc, deps, rows);
  return {
    bytes,
    fileName: printFileName({ ...naming, output: "PDF", qualifier: "all-rows" }),
    overflowRows: pages.flatMap((p, i) => (p.overflowIds.length ? [i + 1] : [])),
  };
}
