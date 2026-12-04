import fontkit from "@pdf-lib/fontkit";
import type { DesignDoc, TextElement } from "@/lib/design/schema";
import { mmToPt } from "@/lib/design/schema";
import { fitText, type MeasureFn } from "./layout";

/**
 * Font metrics from the real TTF (fontkit), shared by the PDF and PNG
 * renderers so both place text identically.
 */
export interface FontMetrics {
  measure: MeasureFn;
  ascentPt: (sizePt: number) => number;
  descentPt: (sizePt: number) => number; // positive number
}

interface FontkitFont {
  unitsPerEm: number;
  ascent: number;
  descent: number;
  layout: (text: string) => { advanceWidth: number };
}

export function metricsFromBytes(bytes: Uint8Array): FontMetrics {
  const font = (fontkit as unknown as { create: (b: Uint8Array) => FontkitFont }).create(bytes);
  const upm = font.unitsPerEm;
  return {
    measure: (text, sizePt) => (font.layout(text).advanceWidth / upm) * sizePt,
    ascentPt: (sizePt) => (font.ascent / upm) * sizePt,
    descentPt: (sizePt) => (Math.abs(font.descent) / upm) * sizePt,
  };
}

export interface LaidOutText {
  el: TextElement;
  text: string;
  sizePt: number;
  trackingPt: number;
  widthPt: number;
  /** offset of the first glyph from the box's left edge */
  offsetXPt: number;
  /** baseline distance from the box's top edge */
  baselineFromTopPt: number;
  overflow: boolean;
}

/** Resolve variable text, fit rules and alignment for every text element. */
export function layoutText(
  doc: DesignDoc,
  metricsFor: (el: TextElement) => FontMetrics,
  variables: Record<string, string> = {},
): LaidOutText[] {
  return doc.elements
    .filter((e): e is TextElement => e.type === "text")
    .map((el) => {
      const m = metricsFor(el);
      const text =
        el.placeholderKey && variables[el.placeholderKey] !== undefined ? variables[el.placeholderKey] : el.text;
      const boxW = mmToPt(el.w);
      const boxH = mmToPt(el.h);

      let sizePt = el.sizePt;
      let trackingPt = 0;
      let overflow = false;
      let widthPt = m.measure(text, sizePt);

      if (el.fit?.mode === "shrink") {
        const fit = fitText({
          text,
          measure: m.measure,
          boxWidthPt: boxW,
          boxHeightPt: boxH,
          minPt: el.fit.minPt,
          maxPt: el.fit.maxPt,
          minTrackingPt: el.fit.minTrackingPt ?? 0,
        });
        sizePt = fit.sizePt;
        trackingPt = fit.trackingPt;
        overflow = fit.overflow;
        widthPt = fit.widthPt;
      } else {
        overflow = widthPt > boxW;
      }

      const offsetXPt = el.align === "left" ? 0 : el.align === "right" ? boxW - widthPt : (boxW - widthPt) / 2;
      const asc = m.ascentPt(sizePt);
      const desc = m.descentPt(sizePt);
      const baselineFromTopPt = (boxH - (asc + desc)) / 2 + asc;

      return { el, text, sizePt, trackingPt, widthPt, offsetXPt, baselineFromTopPt, overflow };
    });
}
