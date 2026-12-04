import { Resvg } from "@resvg/resvg-js";
import type { DesignDoc, FontId } from "@/lib/design/schema";
import { mmToPt } from "@/lib/design/schema";
import { layoutText } from "./measure";
import { loadMetrics, type RenderDeps } from "./render-pdf";

/**
 * High-resolution PNG of the same DesignDoc (same layout as the PDF),
 * rasterised at the product's DPI. Used for proof previews and as a print output.
 */

const FAMILY: Record<FontId, { family: string; weight: number }> = {
  "Inter-Regular": { family: "Inter", weight: 400 },
  "Inter-Bold": { family: "Inter", weight: 700 },
  "Oswald-Bold": { family: "Oswald", weight: 700 },
};

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface PngOptions {
  dpi: number;
  /** absolute paths of the TTF files (see lib/print/fonts.ts fontPath) */
  fontFiles: string[];
  variables?: Record<string, string>;
  /** draw the trim line and print area (for customer proof previews) */
  showGuides?: boolean;
}

export async function buildSvg(
  doc: DesignDoc,
  deps: RenderDeps,
  opts: Pick<PngOptions, "variables" | "showGuides">,
): Promise<{ svg: string; widthPt: number; heightPt: number; overflowIds: string[] }> {
  const { metrics } = await loadMetrics(doc, deps.loadFont);
  const layout = layoutText(doc, (el) => metrics.get(el.font)!, opts.variables ?? {});
  const byId = new Map(layout.map((l) => [l.el.id, l]));

  const bleed = mmToPt(doc.bleedMm);
  const W = mmToPt(doc.widthMm) + 2 * bleed;
  const H = mmToPt(doc.heightMm) + 2 * bleed;
  const parts: string[] = [];

  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="${doc.background ?? "#ffffff"}"/>`);

  // PDF artwork cannot be rasterised here; proofs for it are PDFs (see lib/production/proofs.ts)
  if (doc.artwork) {
    parts.push(
      `<rect x="0" y="0" width="${W}" height="${H}" fill="#eceae4"/>`,
      `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" font-family="Inter" font-weight="700" font-size="${Math.min(W, H) / 12}" fill="#6b6b6b">PDF artwork</text>`,
    );
  }

  for (const el of doc.elements) {
    const x0 = bleed + mmToPt(el.x);
    const y0 = bleed + mmToPt(el.y);
    const rot = el.rotation ? ` transform="rotate(${el.rotation} ${x0} ${y0})"` : "";

    if (el.type === "text") {
      const l = byId.get(el.id)!;
      const f = FAMILY[el.font];
      parts.push(
        `<g${rot}><text x="${x0 + l.offsetXPt}" y="${y0 + l.baselineFromTopPt}" font-family="${f.family}" font-weight="${f.weight}" font-size="${l.sizePt}" letter-spacing="${l.trackingPt}" fill="${el.color}" xml:space="preserve">${esc(l.text)}</text></g>`,
      );
    } else if (deps.loadImage) {
      const data = await deps.loadImage(el.src);
      const mime = data[0] === 0x89 ? "image/png" : "image/jpeg";
      const b64 = Buffer.from(data).toString("base64");
      parts.push(
        `<g${rot}><image x="${x0}" y="${y0}" width="${mmToPt(el.w)}" height="${mmToPt(el.h)}" preserveAspectRatio="none" href="data:${mime};base64,${b64}"/></g>`,
      );
    }
  }

  if (opts.showGuides) {
    const pa = doc.printArea;
    parts.push(
      `<rect x="${bleed}" y="${bleed}" width="${mmToPt(doc.widthMm)}" height="${mmToPt(doc.heightMm)}" fill="none" stroke="#e11d48" stroke-width="0.6"/>`,
      `<rect x="${bleed + mmToPt(pa.x)}" y="${bleed + mmToPt(pa.y)}" width="${mmToPt(pa.w)}" height="${mmToPt(pa.h)}" fill="none" stroke="#2563eb" stroke-width="0.6" stroke-dasharray="3 2"/>`,
    );
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${parts.join("")}</svg>`;
  return { svg, widthPt: W, heightPt: H, overflowIds: layout.filter((l) => l.overflow).map((l) => l.el.id) };
}

export async function renderDesignPng(doc: DesignDoc, deps: RenderDeps, opts: PngOptions) {
  const { svg, widthPt, overflowIds } = await buildSvg(doc, deps, opts);
  const widthPx = Math.round((widthPt / 72) * opts.dpi);
  const png = new Resvg(svg, {
    fitTo: { mode: "width", value: widthPx },
    font: { fontFiles: opts.fontFiles, loadSystemFonts: false, defaultFontFamily: "Inter" },
  })
    .render()
    .asPng();
  return { bytes: new Uint8Array(png), widthPx, overflowIds };
}
