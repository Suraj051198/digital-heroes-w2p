"use server";

import { Resvg } from "@resvg/resvg-js";
import { PDFDocument } from "pdf-lib";
import { z } from "zod";
import { containIn, imageSize, sniffArtwork, unsafeSvgReason } from "@/lib/design/artwork-file";
import { validatePrintArea } from "@/lib/design/constraints";
import { DesignDocSchema, type DesignDoc, type ImageElement } from "@/lib/design/schema";
import { fontPath } from "@/lib/print/fonts";
import { FONT_IDS } from "@/lib/design/schema";
import { createClient } from "@/lib/supabase/server";

export type SaveResult = { ok: true } | { ok: false; error: string };

const MAX_ARTWORK_BYTES = 20 * 1024 * 1024;
const MIN_GOOD_DPI = 150;

/**
 * Save the artwork. The server re-validates everything the browser enforces,
 * so a tampered request cannot put content outside the print area, change the
 * product size, or reference another customer's uploads.
 */
export async function saveDesign(designId: string, rawDoc: unknown): Promise<SaveResult> {
  if (!z.string().uuid().safeParse(designId).success) return { ok: false, error: "Bad design id." };
  const parsed = DesignDocSchema.safeParse(rawDoc);
  if (!parsed.success) return { ok: false, error: "This design is not valid." };
  const doc = parsed.data;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again." };

  const { data: design } = await supabase.from("designs").select("config, design_doc").eq("id", designId).single(); // RLS: owner/admin only
  if (!design) return { ok: false, error: "Design not found." };

  const cfg = design.config as { widthMm?: number; heightMm?: number };
  if (cfg.widthMm !== doc.widthMm || cfg.heightMm !== doc.heightMm) {
    return { ok: false, error: "The artwork size must match the size you configured." };
  }
  // the print area and bleed come from the template, not the browser
  const saved = DesignDocSchema.safeParse(design.design_doc);
  const sameArea = (a: DesignDoc["printArea"], b: DesignDoc["printArea"]) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
  if (saved.success && (!sameArea(saved.data.printArea, doc.printArea) || saved.data.bleedMm !== doc.bleedMm)) {
    return { ok: false, error: "The printable area cannot be changed." };
  }
  for (const el of doc.elements) {
    if (el.type === "image" && !el.src.startsWith(`${user.id}/`)) {
      return { ok: false, error: "An image in this design does not belong to your account." };
    }
  }
  if (doc.artwork && !doc.artwork.path.startsWith(`${user.id}/`)) {
    return { ok: false, error: "The uploaded artwork does not belong to your account." };
  }
  const violations = validatePrintArea(doc);
  if (violations.length > 0) return { ok: false, error: violations[0].message };

  const { error } = await supabase
    .from("designs")
    .update({ design_doc: doc, source: doc.artwork ? "upload" : "editor", upload_path: doc.artwork?.path ?? null })
    .eq("id", designId);
  if (error) return { ok: false, error: "Could not save. Try again." };
  return { ok: true };
}

export type ArtworkResult = { ok: true; doc: DesignDoc; warning?: string } | { ok: false; error: string };

/**
 * "Upload finished artwork instead". The browser uploads the file to the
 * customer's own folder; this checks it by its bytes and places it:
 *  - PNG / JPG: an image element fitted inside the print area (ratio kept)
 *  - SVG:       sanitised, rasterised at the product DPI, then as PNG
 *  - PDF / AI:  page 1 placed edge to edge over trim + bleed
 */
export async function attachArtwork(designId: string, path: string, originalName: string): Promise<ArtworkResult> {
  if (!z.string().uuid().safeParse(designId).success) return { ok: false, error: "Bad design id." };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again." };
  if (!path.startsWith(`${user.id}/artwork/`)) return { ok: false, error: "That file is not yours." };

  const { data: design } = await supabase.from("designs").select("design_doc, product_id").eq("id", designId).single();
  const current = DesignDocSchema.safeParse(design?.design_doc);
  if (!design || !current.success) return { ok: false, error: "Design not found." };
  const { data: product } = await supabase.from("products").select("dpi").eq("id", design.product_id).single();
  const dpi = product?.dpi ?? 300;

  const { data: blob } = await supabase.storage.from("uploads").download(path);
  if (!blob) return { ok: false, error: "Upload not found. Try again." };
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes.length > MAX_ARTWORK_BYTES) return { ok: false, error: "Files must be 20 MB or smaller." };

  const kind = sniffArtwork(bytes);
  const name = originalName.replace(/[^\w .()-]/g, "_").slice(-120) || "artwork";
  const area = current.data.printArea;
  let next: DesignDoc;
  let warning: string | undefined;

  const placeImage = (src: string, w: number, h: number): DesignDoc => {
    const box = containIn(area, w / h);
    const effectiveDpi = Math.round(w / (box.w / 25.4));
    if (effectiveDpi < MIN_GOOD_DPI) {
      warning = `Your image is about ${effectiveDpi} DPI at this size and may print soft. ${MIN_GOOD_DPI}+ DPI is best.`;
    }
    const el: ImageElement = { id: `art-${crypto.randomUUID().slice(0, 8)}`, type: "image", src, ...box, rotation: 0 };
    return { ...current.data, artwork: undefined, elements: [el] };
  };

  if (kind === "png" || kind === "jpg") {
    const size = imageSize(bytes, kind);
    if (!size || !size.w || !size.h) return { ok: false, error: "Could not read the image size." };
    next = placeImage(path, size.w, size.h);
  } else if (kind === "svg") {
    const svg = new TextDecoder().decode(bytes);
    const reason = unsafeSvgReason(svg);
    if (reason) return { ok: false, error: reason };
    let png: Uint8Array;
    let w: number;
    let h: number;
    try {
      const probe = new Resvg(svg);
      const ratio = probe.width / probe.height;
      const box = containIn(area, ratio);
      const targetPx = Math.min(6000, Math.round((box.w / 25.4) * dpi));
      const out = new Resvg(svg, {
        fitTo: { mode: "width", value: targetPx },
        font: { fontFiles: FONT_IDS.map(fontPath), loadSystemFonts: false, defaultFontFamily: "Inter" },
      }).render();
      png = new Uint8Array(out.asPng());
      w = out.width;
      h = out.height;
    } catch {
      return { ok: false, error: "This SVG could not be read. Export it again or upload a PDF." };
    }
    const pngPath = `${user.id}/artwork/${crypto.randomUUID()}.png`;
    const { error } = await supabase.storage.from("uploads").upload(pngPath, png, { contentType: "image/png" });
    if (error) return { ok: false, error: "Could not store the converted SVG." };
    next = placeImage(pngPath, w, h);
  } else if (kind === "pdf") {
    let pdf: PDFDocument;
    try {
      pdf = await PDFDocument.load(bytes);
    } catch {
      return {
        ok: false,
        error: /\.ai$/i.test(name)
          ? "This AI file has no PDF inside. In Illustrator, save with “Create PDF Compatible File” ticked, or export a PDF."
          : "This PDF could not be opened (it may be damaged or password-protected).",
      };
    }
    if (pdf.getPageCount() < 1) return { ok: false, error: "The PDF has no pages." };
    const { width, height } = pdf.getPage(0).getSize();
    const wantRatio = (current.data.widthMm + 2 * current.data.bleedMm) / (current.data.heightMm + 2 * current.data.bleedMm);
    if (Math.abs(width / height - wantRatio) / wantRatio > 0.03) {
      warning = `Your PDF page shape doesn't match ${current.data.widthMm} × ${current.data.heightMm} mm + ${current.data.bleedMm} mm bleed, so it will be stretched to fit. Check the proof carefully.`;
    }
    if (pdf.getPageCount() > 1) warning = `${warning ? `${warning} ` : ""}Only page 1 of ${pdf.getPageCount()} is used.`;
    next = { ...current.data, artwork: { kind: "pdf", path, name }, elements: [] };
  } else {
    return { ok: false, error: "Unsupported file. Upload a PDF, AI (PDF compatible), SVG, PNG or JPG." };
  }

  const violations = validatePrintArea(next);
  if (violations.length) return { ok: false, error: violations[0].message };
  const { error } = await supabase
    .from("designs")
    .update({ design_doc: next, source: "upload", upload_path: path })
    .eq("id", designId);
  if (error) return { ok: false, error: "Could not save. Try again." };
  return { ok: true, doc: next, warning };
}
