import { describe, expect, it } from "vitest";
import { buildDocFromTemplate } from "./from-template";
import { validatePrintArea } from "./constraints";

const tpl = {
  width_mm: 210,
  height_mm: 148,
  print_area: { x: 10, y: 10, w: 190, h: 128 },
  placeholders: [
    {
      id: "number", type: "text", x: 15, y: 30, w: 180, h: 70, text: "1234", font: "Oswald-Bold",
      sizePt: 180, color: "#111111", align: "center", rotation: 0, placeholderKey: "number",
      fit: { mode: "shrink", minPt: 60, maxPt: 200, minTrackingPt: -4 },
    },
  ],
};

describe("buildDocFromTemplate", () => {
  it("keeps the template untouched at its own size", () => {
    const doc = buildDocFromTemplate(tpl, 210, 148, 3);
    expect(doc.printArea).toEqual({ x: 10, y: 10, w: 190, h: 128 });
    expect(doc.elements[0]).toMatchObject({ x: 15, y: 30, w: 180, h: 70, sizePt: 180 });
    expect(validatePrintArea(doc)).toEqual([]);
  });

  it("scales placeholders inside the print area at a different size", () => {
    const doc = buildDocFromTemplate(tpl, 150, 110, 3);
    expect(doc.printArea).toEqual({ x: 10, y: 10, w: 130, h: 90 });
    expect(validatePrintArea(doc)).toEqual([]);
    const el = doc.elements[0];
    expect(el.type === "text" && el.sizePt).toBeLessThan(180);
  });
});
