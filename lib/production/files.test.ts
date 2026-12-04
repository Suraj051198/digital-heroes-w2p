import { describe, expect, it } from "vitest";
import { DesignDocSchema } from "@/lib/design/schema";
import { fakeSupabase } from "@/lib/test/fake-supabase";
import { generateProductionFiles } from "./files";

/**
 * Approval gate: print-ready files exist only for an approved proof, and
 * always from the approved snapshot. Runs the real engine (fonts, pdf-lib,
 * resvg) against an in-memory database and storage.
 */

const label = DesignDocSchema.parse({
  version: 1,
  widthMm: 50,
  heightMm: 50,
  bleedMm: 2,
  printArea: { x: 3, y: 3, w: 44, h: 44 },
  background: "#ffffff",
  elements: [
    { id: "title", type: "text", x: 5, y: 18, w: 40, h: 14, text: "Chai & Co.", font: "Inter-Bold", sizePt: 20, color: "#111111", align: "center", rotation: 0, fit: { mode: "shrink", minPt: 8, maxPt: 28, minTrackingPt: -0.5 } },
  ],
});

const bib = DesignDocSchema.parse({
  version: 1,
  widthMm: 210,
  heightMm: 148,
  bleedMm: 3,
  printArea: { x: 10, y: 10, w: 190, h: 128 },
  elements: [
    { id: "number", type: "text", x: 15, y: 30, w: 180, h: 70, text: "1234", font: "Oswald-Bold", sizePt: 180, color: "#111111", align: "center", rotation: 0, placeholderKey: "number", fit: { mode: "shrink", minPt: 60, maxPt: 200, minTrackingPt: -4 } },
    { id: "name", type: "text", x: 15, y: 104, w: 180, h: 22, text: "RUNNER", font: "Inter-Bold", sizePt: 36, color: "#111111", align: "center", rotation: 0, placeholderKey: "name", fit: { mode: "shrink", minPt: 12, maxPt: 40, minTrackingPt: -1 } },
  ],
});

function job(opts: { proofs: { version: number; status: string; doc?: unknown }[]; csv?: { rows: string; quantity: number }; doc?: typeof label }) {
  const doc = opts.doc ?? label;
  const isCsv = Boolean(opts.csv);
  return fakeSupabase(
    {
      order_items: [
        {
          id: "item-1",
          design_id: "design-1",
          quantity: opts.csv?.quantity ?? 100,
          config: { widthMm: doc.widthMm, heightMm: doc.heightMm },
          csv_path: isCsv ? "user-1/csv/bibs.csv" : null,
          csv_rows: isCsv ? opts.csv!.quantity : null,
          orders: { id: "order-1", order_number: "DH-001001", status: "production", user_id: "user-1", paid_at: "2026-12-04T10:00:00Z", created_at: "2026-12-04T09:00:00Z" },
          products: { id: "p1", name: isCsv ? "Race Bibs" : "Custom Labels", slug: "x", dpi: 300, bleed_mm: doc.bleedMm },
        },
      ],
      proofs: opts.proofs.map((p) => ({ id: `proof-${p.version}`, order_item_id: "item-1", version: p.version, status: p.status, design_snapshot: p.doc ?? doc })),
      production_files: [],
    },
    isCsv ? { "uploads/user-1/csv/bibs.csv": opts.csv!.rows } : {},
  );
}

const writes = (log: ReturnType<typeof fakeSupabase>["db"]["log"]) => log.filter((l) => l.op === "upload" || (l.op === "insert" && l.table === "production_files"));

describe("approval gate", () => {
  it("refuses to make print files while the proof is pending", async () => {
    const { client, db } = job({ proofs: [{ version: 1, status: "pending" }] });
    await expect(generateProductionFiles(client, "item-1")).rejects.toThrow(/locked until the latest proof is approved/);
    expect(writes(db.log)).toEqual([]);
  });

  it("refuses after changes were requested", async () => {
    const { client, db } = job({ proofs: [{ version: 1, status: "changes_requested" }] });
    await expect(generateProductionFiles(client, "item-1")).rejects.toThrow(/locked/);
    expect(writes(db.log)).toEqual([]);
  });

  it("only the LATEST version counts: an approved v1 does not unlock a pending v2", async () => {
    const { client, db } = job({ proofs: [{ version: 1, status: "approved" }, { version: 2, status: "pending" }] });
    await expect(generateProductionFiles(client, "item-1")).rejects.toThrow(/locked/);
    expect(writes(db.log)).toEqual([]);
  });

  it("refuses when there is no proof at all", async () => {
    const { client } = job({ proofs: [] });
    await expect(generateProductionFiles(client, "item-1")).rejects.toThrow(/locked/);
  });

  it("refuses an approved snapshot whose size differs from what was paid for", async () => {
    const big = { ...label, widthMm: 300, heightMm: 300, printArea: { x: 3, y: 3, w: 294, h: 294 } };
    const { client, db } = job({ proofs: [{ version: 1, status: "approved", doc: big }] });
    await expect(generateProductionFiles(client, "item-1")).rejects.toThrow(/order is for 50 × 50 mm/);
    expect(writes(db.log)).toEqual([]);
  });

  it("once approved: a print-ready PDF and a 300 DPI PNG, named by convention", async () => {
    const { client, db } = job({ proofs: [{ version: 1, status: "approved" }] });
    const res = await generateProductionFiles(client, "item-1");
    expect(res.files.map((f) => [f.kind, f.path])).toEqual([
      ["pdf", "DH-001001/DH-001001_CustomLabels_20261204_PDF.pdf"],
      ["png", "DH-001001/DH-001001_CustomLabels_20261204_PNG.png"],
    ]);
    const rows = db.tables.production_files;
    expect(rows.map((r) => r.proof_id)).toEqual(["proof-1", "proof-1"]);
    const png = db.files.get("production/DH-001001/DH-001001_CustomLabels_20261204_PNG.png")!;
    // (50 + 2 × 2 mm bleed) at 300 DPI
    expect(new DataView(png.buffer, png.byteOffset).getUint32(16)).toBe(Math.round((54 / 25.4) * 300));
  });

  it("regenerating replaces the previous set instead of piling up", async () => {
    const { client, db } = job({ proofs: [{ version: 1, status: "approved" }] });
    await generateProductionFiles(client, "item-1");
    await generateProductionFiles(client, "item-1");
    expect(db.tables.production_files).toHaveLength(2);
    expect(db.log.some((l) => l.op === "remove" && l.bucket === "production")).toBe(true);
  });
});

describe("CSV job files", () => {
  const csv = "number,name\n101,Asha Patil\n102,Rohan Deshmukh\n103,Meera Joshi\n";

  it("writes the all-rows PDF and the per-row zip after approval", async () => {
    const { client } = job({ doc: bib, csv: { rows: csv, quantity: 3 }, proofs: [{ version: 1, status: "approved" }] });
    const res = await generateProductionFiles(client, "item-1");
    expect(res.files.map((f) => f.path)).toEqual([
      "DH-001001/DH-001001_RaceBibs_20261204_PDF_all-rows.pdf",
      "DH-001001/DH-001001_RaceBibs_20261204_ZIP.zip",
    ]);
  });

  it("refuses when the CSV has more rows than were paid for", async () => {
    const { client, db } = job({ doc: bib, csv: { rows: csv, quantity: 2 }, proofs: [{ version: 1, status: "approved" }] });
    await expect(generateProductionFiles(client, "item-1")).rejects.toThrow(/3 rows but 2 pieces were paid for/);
    expect(writes(db.log)).toEqual([]);
  });
});
