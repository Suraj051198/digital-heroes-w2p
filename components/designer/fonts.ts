import type { FontId } from "@/lib/design/schema";

/** Same TTFs as the print engine (see globals.css @font-face) so preview == print. */
export const FONT_CSS: Record<FontId, { family: string; weight: "normal" | "bold" }> = {
  "Inter-Regular": { family: "Inter", weight: "normal" },
  "Inter-Bold": { family: "Inter", weight: "bold" },
  "Oswald-Bold": { family: "Oswald", weight: "bold" },
};

export const FONT_LABELS: Record<FontId, string> = {
  "Inter-Regular": "Inter",
  "Inter-Bold": "Inter Bold",
  "Oswald-Bold": "Oswald Bold",
};

let ctx: CanvasRenderingContext2D | null = null;

/** Width of `text` set at `sizePt`, in pt (canvas measures in the units of the font size). */
export function measureTextPt(font: FontId, text: string, sizePt: number): number {
  ctx ??= document.createElement("canvas").getContext("2d");
  if (!ctx) return 0;
  const f = FONT_CSS[font];
  ctx.font = `${f.weight} ${sizePt}px ${f.family}`;
  return ctx.measureText(text).width;
}

export async function loadDesignerFonts() {
  await Promise.all([
    document.fonts.load("400 16px Inter"),
    document.fonts.load("700 16px Inter"),
    document.fonts.load("700 16px Oswald"),
  ]);
}
