import fontkit from "@pdf-lib/fontkit";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, decodePDFRawStream } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { FONT_IDS, type FontId } from "@/lib/design/schema";
import { loadFont, SUBSET_SAFE } from "./fonts";

/**
 * pdf-lib's font subsetter corrupts some TrueType fonts (Inter's glyf data
 * comes out truncated). Subsetting matters for CSV jobs, where every row is
 * its own PDF, so fonts are only subset when listed in SUBSET_SAFE.
 * This test proves every SUBSET_SAFE font round-trips: each glyph drawn from
 * the subset has exactly the outline of the glyph in the original TTF.
 */

interface FkGlyph {
  path: { toSVG: () => string };
}
interface FkFont {
  layout: (t: string) => { glyphs: FkGlyph[] };
  getGlyph: (id: number) => FkGlyph;
}
const fk = fontkit as unknown as { create: (b: Uint8Array) => FkFont };

const SAMPLE = "ALEXANDRA Fernandes-Kulkarni 0123456789 · & Office fi fl";

async function subsetRoundTrip(id: FontId) {
  const original = await loadFont(id);
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(original, { subset: true });
  pdf.addPage([400, 100]).drawText(SAMPLE, { x: 10, y: 40, size: 12, font });
  const reloaded = await PDFDocument.load(await pdf.save());

  // FontDescriptor -> /FontFile2 holds the embedded TrueType program
  let fontFile: Uint8Array | null = null;
  for (const [, obj] of reloaded.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFDict && obj.get(PDFName.of("FontFile2"))) {
      const ref = obj.get(PDFName.of("FontFile2"));
      const stream = ref instanceof PDFRef ? reloaded.context.lookup(ref) : ref;
      if (stream instanceof PDFRawStream) fontFile = decodePDFRawStream(stream).decode();
    }
  }

  // the glyph ids written by `<....> Tj`
  const contents = reloaded.getPage(0).node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray().map((r) => reloaded.context.lookup(r)) : [contents];
  const ops = streams
    .map((s) => (s instanceof PDFRawStream ? new TextDecoder("latin1").decode(decodePDFRawStream(s).decode()) : ""))
    .join("\n");
  const hex = /<([0-9A-Fa-f]+)>\s*Tj/.exec(ops)?.[1] ?? "";
  const glyphIds = hex.match(/.{4}/g)?.map((h) => parseInt(h, 16)) ?? [];
  return { original, fontFile, glyphIds };
}

describe("font subsetting", () => {
  const safe = FONT_IDS.filter((id) => SUBSET_SAFE[id]);

  it("has at least one font that is safe to subset", () => {
    expect(safe.length).toBeGreaterThan(0);
  });

  for (const id of safe) {
    it(`${id}: subset glyphs have the original outlines`, async () => {
      const { original, fontFile, glyphIds } = await subsetRoundTrip(id);
      expect(fontFile).not.toBeNull();
      const want = fk.create(original).layout(SAMPLE).glyphs.map((g) => g.path.toSVG());
      const sub = fk.create(fontFile!);
      const got = glyphIds.map((gid) => sub.getGlyph(gid).path.toSVG());
      expect(got).toEqual(want);
    });
  }
});
