import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { mergeCsvInParts, mergeCsvToSinglePdf } from "@/lib/print/csv-merge";
import { printFileName, productionPath } from "@/lib/print/naming";
import { renderDesignPdf } from "@/lib/print/render-pdf";
import { renderDesignPng } from "@/lib/print/render-png";
import { allFontFiles, loadCsvRows, loadItemContext, storageDeps, uploadBytes } from "./context";
import { assertFitsOrder, checkDoc } from "./proofs";

/**
 * Print-file engine (server-side only). Renders the APPROVED proof snapshot:
 *  - standard job: print-ready PDF (trim + bleed boxes) + PNG at the product DPI
 *  - CSV job:      all-rows PDF (page per row) + per-row PDFs in zip parts
 * Files go to production/{order_number}/OrderID_ProductType_Date_Output.ext.
 * Re-running replaces the previous set. The DB trigger refuses any file row
 * without an approved proof, so this cannot run ahead of the approval gate.
 */

const MAX_PNG_PX = 8000;

export interface GeneratedFile {
  kind: "pdf" | "png" | "zip";
  path: string;
}

export interface GenerateResult {
  files: GeneratedFile[];
  warnings: string[];
}

export async function generateProductionFiles(admin: SupabaseClient, orderItemId: string): Promise<GenerateResult> {
  const ctx = await loadItemContext(admin, orderItemId);

  const { data: proof } = await admin
    .from("proofs")
    .select("id, version, status, design_snapshot")
    .eq("order_item_id", ctx.itemId)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!proof || proof.status !== "approved") throw new Error("Print files are locked until the latest proof is approved.");

  const doc = checkDoc(proof.design_snapshot);
  await assertFitsOrder(admin, ctx, doc);
  const deps = storageDeps(admin, ctx.userId);
  const naming = { orderNumber: ctx.orderNumber, productType: ctx.product.name, date: new Date(ctx.paidAt ?? ctx.createdAt) };
  const files: GeneratedFile[] = [];
  const warnings: string[] = [];

  // replace any earlier set (regeneration)
  const { data: old } = await admin.from("production_files").select("id, storage_path").eq("order_item_id", ctx.itemId);
  if (old?.length) {
    await admin.storage.from("production").remove(old.map((f) => f.storage_path));
    await admin.from("production_files").delete().in("id", old.map((f) => f.id));
  }

  async function store(kind: GeneratedFile["kind"], fileName: string, bytes: Uint8Array, contentType: string) {
    const path = productionPath(ctx.orderNumber, fileName);
    await uploadBytes(admin, "production", path, bytes, contentType);
    const { error } = await admin
      .from("production_files")
      .insert({ order_item_id: ctx.itemId, proof_id: proof!.id, kind, storage_path: path });
    if (error) throw new Error(`Could not record ${fileName}: ${error.message}`);
    files.push({ kind, path });
  }

  const rows = await loadCsvRows(admin, ctx, doc);
  if (rows && rows.length !== ctx.quantity) {
    throw new Error(`The CSV has ${rows.length} rows but ${ctx.quantity} pieces were paid for.`);
  }

  if (rows) {
    const merged = await mergeCsvToSinglePdf(doc, rows, deps, naming);
    await store("pdf", merged.fileName, merged.bytes, "application/pdf");
    const overflow = new Set(merged.overflowRows);
    for await (const part of mergeCsvInParts(doc, rows, deps, naming)) {
      await store("zip", part.zipName, part.zip, "application/zip");
    }
    if (overflow.size) {
      warnings.push(`${overflow.size} CSV row(s) overflow even at the minimum font size: rows ${[...overflow].slice(0, 10).join(", ")}.`);
    }
  } else {
    const pdf = await renderDesignPdf(doc, deps);
    await store("pdf", printFileName({ ...naming, output: "PDF" }), pdf.bytes, "application/pdf");
    if (pdf.overflowIds.length) warnings.push(`Text overflows its box: ${pdf.overflowIds.join(", ")}.`);

    if (doc.artwork) {
      warnings.push("Uploaded PDF artwork: PNG output skipped (vector PDF is the print master). Check bleed in pre-press.");
    } else {
      const longestIn = Math.max(doc.widthMm, doc.heightMm) / 25.4 + (2 * doc.bleedMm) / 25.4;
      const dpi = Math.min(ctx.product.dpi, Math.floor(MAX_PNG_PX / longestIn));
      if (dpi < ctx.product.dpi) warnings.push(`PNG rendered at ${dpi} DPI (size cap ${MAX_PNG_PX}px); the PDF is full resolution.`);
      const png = await renderDesignPng(doc, deps, { dpi, fontFiles: allFontFiles() });
      await store("png", printFileName({ ...naming, output: "PNG" }), png.bytes, "image/png");
    }
  }

  return { files, warnings };
}
