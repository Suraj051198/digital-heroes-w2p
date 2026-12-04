import fontkit from "@pdf-lib/fontkit";
import {
  PDFDocument,
  type PDFEmbeddedPage,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  concatTransformationMatrix,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setCharacterSpacing,
} from "pdf-lib";
import type { DesignDoc, FontId } from "@/lib/design/schema";
import { mmToPt } from "@/lib/design/schema";
import { SUBSET_SAFE } from "./font-policy";
import { layoutText, metricsFromBytes, type FontMetrics, type LaidOutText } from "./measure";

/**
 * Print-ready PDF: page = trim + bleed on every side, TrimBox/BleedBox set,
 * fonts embedded, text kept as vector. Runs on the server only.
 *
 * One page per variable set: a normal order renders one page; a CSV job can
 * render every row into one document (fonts and images embedded once).
 */

export interface RenderDeps {
  loadFont: (id: FontId) => Promise<Uint8Array>;
  /** bytes of a file in the uploads bucket (designer images, PDF artwork) */
  loadImage?: (src: string) => Promise<Uint8Array>;
}

export interface PageResult {
  layout: LaidOutText[];
  overflowIds: string[];
}

export interface RenderResult extends PageResult {
  bytes: Uint8Array;
}

export interface MultiRenderResult {
  bytes: Uint8Array;
  pages: PageResult[];
}

export function hexToRgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/** Rotate clockwise (visual) by `deg` around (px, py) in PDF space (y up). */
function rotateAround(page: PDFPage, deg: number, px: number, py: number) {
  if (!deg) return;
  const phi = (-deg * Math.PI) / 180;
  const c = Math.cos(phi);
  const s = Math.sin(phi);
  page.pushOperators(concatTransformationMatrix(c, s, -s, c, px - px * c + py * s, py - px * s - py * c));
}

export async function loadMetrics(doc: DesignDoc, loadFont: RenderDeps["loadFont"]) {
  const ids = [...new Set(doc.elements.flatMap((e) => (e.type === "text" ? [e.font] : [])))];
  const bytes = new Map<FontId, Uint8Array>();
  const metrics = new Map<FontId, FontMetrics>();
  for (const id of ids) {
    const b = await loadFont(id);
    bytes.set(id, b);
    metrics.set(id, metricsFromBytes(b));
  }
  return { bytes, metrics };
}

export function isPng(data: Uint8Array) {
  return data[0] === 0x89 && data[1] === 0x50;
}
export function isJpg(data: Uint8Array) {
  return data[0] === 0xff && data[1] === 0xd8;
}

export async function renderDesignPdf(
  doc: DesignDoc,
  deps: RenderDeps,
  variables: Record<string, string> = {},
): Promise<RenderResult> {
  const { bytes, pages } = await renderDesignPages(doc, deps, [variables]);
  return { bytes, ...pages[0] };
}

/** Render one page per entry of `rows` (variable data), sharing fonts and images. */
export async function renderDesignPages(
  doc: DesignDoc,
  deps: RenderDeps,
  rows: Record<string, string>[],
): Promise<MultiRenderResult> {
  if (rows.length === 0) throw new Error("Nothing to render: no rows.");
  const { bytes: fontBytes, metrics } = await loadMetrics(doc, deps.loadFont);

  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle("Print-ready artwork");
  pdf.setProducer("Digital Heroes W2P");

  const embedded = new Map<FontId, PDFFont>();
  for (const [id, b] of fontBytes) embedded.set(id, await pdf.embedFont(b, { subset: SUBSET_SAFE[id] }));

  // images and PDF artwork are embedded once and reused on every page
  const images = new Map<string, PDFImage>();
  for (const el of doc.elements) {
    if (el.type !== "image" || images.has(el.src)) continue;
    if (!deps.loadImage) throw new Error("Image element found but no image loader was provided.");
    const data = await deps.loadImage(el.src);
    if (!isPng(data) && !isJpg(data)) throw new Error(`Unsupported image for "${el.id}": use PNG or JPG.`);
    images.set(el.src, isPng(data) ? await pdf.embedPng(data) : await pdf.embedJpg(data));
  }
  let artwork: PDFEmbeddedPage | null = null;
  if (doc.artwork) {
    if (!deps.loadImage) throw new Error("PDF artwork found but no file loader was provided.");
    [artwork] = await pdf.embedPdf(await deps.loadImage(doc.artwork.path), [0]);
  }

  const pages: PageResult[] = [];
  for (const variables of rows) {
    const layout = layoutText(doc, (el) => metrics.get(el.font)!, variables);
    drawPage(pdf, doc, layout, embedded, images, artwork);
    pages.push({ layout, overflowIds: layout.filter((l) => l.overflow).map((l) => l.el.id) });
  }

  return { bytes: await pdf.save(), pages };
}

function drawPage(
  pdf: PDFDocument,
  doc: DesignDoc,
  layout: LaidOutText[],
  fonts: Map<FontId, PDFFont>,
  images: Map<string, PDFImage>,
  artwork: PDFEmbeddedPage | null,
) {
  const bleed = mmToPt(doc.bleedMm);
  const W = mmToPt(doc.widthMm) + 2 * bleed;
  const H = mmToPt(doc.heightMm) + 2 * bleed;
  const page = pdf.addPage([W, H]);
  page.setBleedBox(0, 0, W, H);
  page.setTrimBox(bleed, bleed, mmToPt(doc.widthMm), mmToPt(doc.heightMm));

  if (doc.background) {
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: hexToRgb(doc.background) });
  }
  // uploaded finished artwork: page 1 scaled over trim + bleed (customer supplies bleed)
  if (artwork) page.drawPage(artwork, { x: 0, y: 0, width: W, height: H });

  const textById = new Map(layout.map((l) => [l.el.id, l]));

  for (const el of doc.elements) {
    const x0 = bleed + mmToPt(el.x);
    const yTop = H - (bleed + mmToPt(el.y));

    page.pushOperators(pushGraphicsState());
    rotateAround(page, el.rotation ?? 0, x0, yTop);

    if (el.type === "text") {
      const l = textById.get(el.id)!;
      if (l.trackingPt) page.pushOperators(setCharacterSpacing(l.trackingPt));
      page.drawText(l.text, {
        x: x0 + l.offsetXPt,
        y: yTop - l.baselineFromTopPt,
        size: l.sizePt,
        font: fonts.get(el.font)!,
        color: hexToRgb(el.color),
      });
      if (l.trackingPt) page.pushOperators(setCharacterSpacing(0));
    } else {
      const h = mmToPt(el.h);
      page.drawImage(images.get(el.src)!, { x: x0, y: yTop - h, width: mmToPt(el.w), height: h });
    }

    page.pushOperators(popGraphicsState());
  }
}

/** Uploaded finished artwork (PDF): place page 1 scaled onto trim + bleed. */
export async function renderUploadedPdf(
  upload: Uint8Array,
  size: { widthMm: number; heightMm: number; bleedMm: number },
): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  const bleed = mmToPt(size.bleedMm);
  const W = mmToPt(size.widthMm) + 2 * bleed;
  const H = mmToPt(size.heightMm) + 2 * bleed;
  const page = out.addPage([W, H]);
  page.setBleedBox(0, 0, W, H);
  page.setTrimBox(bleed, bleed, mmToPt(size.widthMm), mmToPt(size.heightMm));
  const [embedded] = await out.embedPdf(upload, [0]);
  page.drawPage(embedded, { x: 0, y: 0, width: W, height: H });
  return out.save();
}
