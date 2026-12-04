import { DesignDocSchema, type DesignDoc, type DesignElement } from "./schema";

export interface TemplateRow {
  width_mm: number | string;
  height_mm: number | string;
  print_area: { x: number; y: number; w: number; h: number };
  placeholders: unknown;
}

/**
 * Build a starting DesignDoc from a template at the customer's chosen size.
 * Templates are authored at one size; when the customer picks another, the
 * safe margin stays constant and the placeholders scale with the print area.
 */
export function buildDocFromTemplate(tpl: TemplateRow, widthMm: number, heightMm: number, bleedMm: number): DesignDoc {
  const tw = Number(tpl.width_mm);
  const th = Number(tpl.height_mm);
  const marginX = tpl.print_area.x;
  const marginY = tpl.print_area.y;
  // keep the margin, but never let it eat more than a third of the product
  const mx = Math.min(marginX, widthMm / 3);
  const my = Math.min(marginY, heightMm / 3);
  const printArea = { x: mx, y: my, w: widthMm - 2 * mx, h: heightMm - 2 * my };

  const sx = printArea.w / tpl.print_area.w;
  const sy = printArea.h / tpl.print_area.h;
  const sFont = Math.min(sx, sy);
  const round = (n: number) => Math.round(n * 100) / 100;

  const elements = (Array.isArray(tpl.placeholders) ? tpl.placeholders : []).map((raw): DesignElement => {
    const el = raw as DesignElement;
    const scaled = {
      ...el,
      x: round(printArea.x + (el.x - tpl.print_area.x) * sx),
      y: round(printArea.y + (el.y - tpl.print_area.y) * sy),
      w: round(el.w * sx),
      h: round(el.h * sy),
    };
    if (scaled.type === "text") {
      scaled.sizePt = round(scaled.sizePt * sFont);
      if (scaled.fit) {
        scaled.fit = {
          ...scaled.fit,
          minPt: round(scaled.fit.minPt * sFont),
          maxPt: round(scaled.fit.maxPt * sFont),
          minTrackingPt: scaled.fit.minTrackingPt * sFont,
        };
      }
    }
    return scaled;
  });

  void tw;
  void th;
  return DesignDocSchema.parse({
    version: 1,
    widthMm,
    heightMm,
    bleedMm,
    printArea,
    background: "#ffffff",
    elements,
  });
}
