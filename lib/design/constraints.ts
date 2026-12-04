import type { DesignDoc, DesignElement, Rect } from "./schema";

/**
 * Print-area rules shared by the designer (to stop a drag) and the server
 * (to reject a tampered design). Rotation is clockwise around the element's
 * top-left corner, matching Konva's default origin.
 */

const EPS = 0.01; // mm tolerance for floating point

export function rotatedBounds(el: Pick<DesignElement, "x" | "y" | "w" | "h" | "rotation">): Rect {
  const rad = ((el.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const corners = [
    [0, 0],
    [el.w, 0],
    [el.w, el.h],
    [0, el.h],
  ].map(([dx, dy]) => [el.x + dx * cos - dy * sin, el.y + dx * sin + dy * cos]);
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return { x: minX, y: minY, w: Math.max(...xs) - minX, h: Math.max(...ys) - minY };
}

export function isInside(inner: Rect, outer: Rect): boolean {
  return (
    inner.x >= outer.x - EPS &&
    inner.y >= outer.y - EPS &&
    inner.x + inner.w <= outer.x + outer.w + EPS &&
    inner.y + inner.h <= outer.y + outer.h + EPS
  );
}

export interface Violation {
  elementId: string;
  message: string;
}

/** Every element must sit fully inside the print area, which must sit inside the trim. */
export function validatePrintArea(doc: DesignDoc): Violation[] {
  const violations: Violation[] = [];
  const trim: Rect = { x: 0, y: 0, w: doc.widthMm, h: doc.heightMm };
  if (!isInside(doc.printArea, trim)) {
    violations.push({ elementId: "printArea", message: "Print area extends beyond the product size." });
  }
  for (const el of doc.elements) {
    if (!isInside(rotatedBounds(el), doc.printArea)) {
      violations.push({ elementId: el.id, message: `"${el.id}" is outside the printable area.` });
    }
  }
  return violations;
}

/** Clamp an unrotated element's position into the print area (Konva dragBoundFunc helper). */
export function clampPosition(el: Pick<Rect, "w" | "h">, pos: { x: number; y: number }, area: Rect) {
  const w = Math.min(el.w, area.w);
  const h = Math.min(el.h, area.h);
  return {
    x: Math.min(Math.max(pos.x, area.x), area.x + area.w - w),
    y: Math.min(Math.max(pos.y, area.y), area.y + area.h - h),
  };
}
