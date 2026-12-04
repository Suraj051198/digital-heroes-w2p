import "server-only";
import { buildDocFromTemplate, type TemplateRow } from "@/lib/design/from-template";
import { loadFont } from "@/lib/print/fonts";
import { buildSvg } from "@/lib/print/render-png";

/**
 * Live examples for the gallery: each division's default template rendered
 * by the print engine itself (the same layout code that writes the PDFs),
 * with realistic sample content.
 */

const SAMPLES: Record<string, { background: string; color: string; variables?: Record<string, string>; text?: Record<string, string> }> = {
  "labels-stickers": { background: "#ff5a1f", color: "#ffffff", text: { title: "Chai & Co." } },
  "race-numbers": { background: "#fde047", color: "#141414", variables: { number: "1042", name: "ASHA PATIL" } },
  "mtb-boards": { background: "#ffffff", color: "#141414", variables: { number: "27" } },
  stamps: { background: "#ffffff", color: "#1d4ed8", text: { line1: "PATIL TRADERS", line2: "Received · Pune 411001" } },
  trophies: { background: "#e6f0f2", color: "#0f3d47", text: { award: "BEST IN SHOW" } },
  "laser-cut": { background: "#d9b38c", color: "#3b2414", text: { sign: "WORKSHOP" } },
};

export async function renderSample(divisionSlug: string, tpl: TemplateRow & { width_mm: number | string; height_mm: number | string }) {
  const s = SAMPLES[divisionSlug] ?? { background: "#ffffff", color: "#141414" };
  const doc = buildDocFromTemplate(tpl, Number(tpl.width_mm), Number(tpl.height_mm), 0);
  doc.background = s.background;
  doc.elements = doc.elements.map((el) =>
    el.type === "text" ? { ...el, color: s.color, text: s.text?.[el.id] ?? el.text } : el,
  );
  const { svg } = await buildSvg(doc, { loadFont }, { variables: s.variables ?? {} });
  return svg;
}
