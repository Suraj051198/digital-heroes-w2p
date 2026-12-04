import { mkdirSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DesignDocSchema, type DesignDoc } from "@/lib/design/schema";
import { validatePrintArea } from "@/lib/design/constraints";
import { fontPath, FONT_FILES, loadFont } from "./fonts";
import { PDFDocument } from "pdf-lib";
import { mergeCsv, mergeCsvInParts, mergeCsvToSinglePdf, parseVariableCsv, placeholderKeys } from "./csv-merge";
import { printFileName } from "./naming";
import { renderDesignPages, renderDesignPdf } from "./render-pdf";
import { renderDesignPng } from "./render-png";
import type { FontId } from "@/lib/design/schema";

const OUT = process.env.PRINT_TEST_OUT; // set to a folder to inspect the files

const bib: DesignDoc = DesignDocSchema.parse({
  version: 1,
  widthMm: 210,
  heightMm: 148,
  bleedMm: 3,
  printArea: { x: 10, y: 10, w: 190, h: 128 },
  background: "#fde047",
  elements: [
    { id: "event", type: "text", x: 15, y: 14, w: 180, h: 12, text: "PUNE CITY 10K · 2026", font: "Inter-Bold", sizePt: 22, color: "#111111", align: "center", rotation: 0 },
    { id: "number", type: "text", x: 15, y: 30, w: 180, h: 70, text: "1234", font: "Oswald-Bold", sizePt: 180, color: "#111111", align: "center", rotation: 0, placeholderKey: "number", fit: { mode: "shrink", minPt: 60, maxPt: 200, minTrackingPt: -4 } },
    { id: "name", type: "text", x: 15, y: 104, w: 180, h: 22, text: "RUNNER NAME", font: "Inter-Bold", sizePt: 36, color: "#111111", align: "center", rotation: 0, placeholderKey: "name", fit: { mode: "shrink", minPt: 12, maxPt: 40, minTrackingPt: -1 } },
  ],
});

const deps = { loadFont: (id: FontId) => loadFont(id) };

describe("print engine", () => {
  it("keeps the sample bib inside its print area", () => {
    expect(validatePrintArea(bib)).toEqual([]);
    const moved = { ...bib, elements: [{ ...bib.elements[0], x: 2 }] };
    expect(validatePrintArea(moved)).toHaveLength(1);
  });

  it("renders a PDF with bleed and shrink-to-fit", async () => {
    const long = await renderDesignPdf(bib, deps, { number: "1234", name: "ALEXANDRA FERNANDES-KULKARNI" });
    expect(long.bytes.byteLength).toBeGreaterThan(1000);
    const name = long.layout.find((l) => l.el.id === "name")!;
    expect(name.sizePt).toBeLessThan(40);
    expect(name.sizePt).toBeGreaterThanOrEqual(12);
    expect(long.overflowIds).toEqual([]);
    if (OUT) {
      mkdirSync(OUT, { recursive: true });
      writeFileSync(`${OUT}/bib.pdf`, long.bytes);
    }
  });

  it("renders a 300 DPI PNG of the same layout", async () => {
    const png = await renderDesignPng(bib, deps, {
      dpi: 300,
      fontFiles: (Object.keys(FONT_FILES) as FontId[]).map(fontPath),
      variables: { number: "0042", name: "SURAJ SONAWANE" },
      showGuides: true,
    });
    expect(png.widthPx).toBe(Math.round((216 / 25.4) * 300));
    expect(png.bytes[0]).toBe(0x89);
    if (OUT) writeFileSync(`${OUT}/bib-proof.png`, png.bytes);
  });

  it("merges a CSV into one PDF per row", async () => {
    const csv = "Number,Name\n101,Asha Patil\n102,Rohan Deshmukh\n\n103,Meera Joshi\n";
    const keys = placeholderKeys(bib);
    expect(keys.sort()).toEqual(["name", "number"]);
    const { rows, errors } = parseVariableCsv(csv, keys, 500);
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(3);
    const res = await mergeCsv(bib, rows, deps, { orderNumber: "DH-001001", productType: "race bibs", date: new Date("2026-12-04T10:00:00Z") });
    expect(res.files.map((f) => f.fileName)).toEqual([
      "DH-001001_RaceBibs_20261204_PDF_row-001.pdf",
      "DH-001001_RaceBibs_20261204_PDF_row-002.pdf",
      "DH-001001_RaceBibs_20261204_PDF_row-003.pdf",
    ]);
    expect(res.zipName).toBe("DH-001001_RaceBibs_20261204_ZIP.zip");
    if (OUT) writeFileSync(`${OUT}/${res.zipName}`, res.zip);
  });

  it("reports CSV problems clearly", () => {
    const { errors } = parseVariableCsv("number\n1\n", ["number", "name"], 500);
    expect(errors.join(" ")).toMatch(/Missing column/);
    expect(printFileName({ orderNumber: "DH-1", productType: "labels", date: new Date("2026-01-02"), output: "PNG" })).toBe(
      "DH-1_Labels_20260102_PNG.png",
    );
  });
  it("merges every CSV row into one multi-page PDF", async () => {
    const rows = [
      { number: "1", name: "A" },
      { number: "22", name: "BEATRIX VON HOHENZOLLERN-SIGMARINGEN" },
      { number: "333", name: "C" },
    ];
    const naming = { orderNumber: "DH-001002", productType: "Race Bibs", date: new Date("2026-12-04T10:00:00Z") };
    const merged = await mergeCsvToSinglePdf(bib, rows, deps, naming);
    expect(merged.fileName).toBe("DH-001002_RaceBibs_20261204_PDF_all-rows.pdf");
    const pdf = await PDFDocument.load(merged.bytes);
    expect(pdf.getPageCount()).toBe(3);
    // every page keeps trim + bleed
    const { width } = pdf.getPage(2).getSize();
    expect(Math.round(width)).toBe(Math.round(((210 + 6) / 25.4) * 72));
    expect(merged.overflowRows).toEqual([]);
  });

  it("splits per-row PDFs into zip parts with predictable names", async () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({ number: String(i + 1), name: `RUNNER ${i + 1}` }));
    const naming = { orderNumber: "DH-001003", productType: "Race Bibs", date: new Date("2026-12-04T10:00:00Z") };
    const parts = [];
    for await (const p of mergeCsvInParts(bib, rows, deps, naming, 2)) parts.push(p);
    expect(parts.map((p) => [p.zipName, p.firstRow, p.lastRow])).toEqual([
      ["DH-001003_RaceBibs_20261204_ZIP_part-1-of-3.zip", 1, 2],
      ["DH-001003_RaceBibs_20261204_ZIP_part-2-of-3.zip", 3, 4],
      ["DH-001003_RaceBibs_20261204_ZIP_part-3-of-3.zip", 5, 5],
    ]);
    const single = [];
    for await (const p of mergeCsvInParts(bib, rows.slice(0, 2), deps, naming)) single.push(p.zipName);
    expect(single).toEqual(["DH-001003_RaceBibs_20261204_ZIP.zip"]);
  });

  it("rejects a CSV for a design without variable fields", () => {
    const { errors } = parseVariableCsv("a,b\n1,2\n", [], 500);
    expect(errors.join(" ")).toMatch(/no variable fields/);
  });

  it("places uploaded PDF artwork edge to edge under designer elements", async () => {
    // a customer's "finished artwork" PDF at trim + bleed
    const art = await PDFDocument.create();
    art.addPage([mmPt(56), mmPt(56)]).drawRectangle({ x: 0, y: 0, width: mmPt(56), height: mmPt(56) });
    const artBytes = await art.save();
    const doc = DesignDocSchema.parse({
      version: 1, widthMm: 50, heightMm: 50, bleedMm: 3,
      printArea: { x: 3, y: 3, w: 44, h: 44 },
      artwork: { kind: "pdf", path: "user-1/artwork/logo.pdf", name: "logo.pdf" },
      elements: [{ id: "t", type: "text", x: 5, y: 20, w: 40, h: 10, text: "OVERLAY", font: "Oswald-Bold", sizePt: 20, color: "#ffffff", align: "center", rotation: 0 }],
    });
    const asked: string[] = [];
    const out = await renderDesignPdf(doc, { ...deps, loadImage: async (src) => (asked.push(src), artBytes) });
    expect(asked).toEqual(["user-1/artwork/logo.pdf"]);
    const pdf = await PDFDocument.load(out.bytes);
    const page = pdf.getPage(0);
    expect(Math.round(page.getWidth())).toBe(Math.round(mmPt(56)));
    expect(Math.round(page.getTrimBox().x)).toBe(Math.round(mmPt(3)));
  });

  it("embeds an image once for every page of a multi-page render", async () => {
    const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAYAAAC56t6BAAAAEUlEQVR4nGP4z8DwH4QZYAwAX+YH+Q2Kr5wAAAAASUVORK5CYII="), (c) => c.charCodeAt(0));
    const doc = { ...bib, elements: [...bib.elements, { id: "logo", type: "image" as const, src: "u/logo.png", x: 160, y: 12, w: 20, h: 20, rotation: 0 }] };
    let loads = 0;
    const res = await renderDesignPages(doc, { ...deps, loadImage: async () => (loads++, png) }, [{ number: "1" }, { number: "2" }, { number: "3" }]);
    expect(loads).toBe(1);
    expect((await PDFDocument.load(res.bytes)).getPageCount()).toBe(3);
  });
});

const mmPt = (mm: number) => (mm / 25.4) * 72;
