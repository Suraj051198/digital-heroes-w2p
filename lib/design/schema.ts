import { z } from "zod";

/**
 * DesignDoc — the single description of an artwork, in millimetres from the
 * TRIM top-left corner. The Konva designer edits it, the server validates it,
 * and the print engine renders the exact same document to PDF and PNG.
 */

export const FONT_IDS = ["Inter-Regular", "Inter-Bold", "Oswald-Bold"] as const;
export type FontId = (typeof FONT_IDS)[number];

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Colour must be a hex value like #112233");

export const RectSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  w: z.number().positive(),
  h: z.number().positive(),
});
export type Rect = z.infer<typeof RectSchema>;

export const FitRuleSchema = z.object({
  mode: z.enum(["none", "shrink"]),
  minPt: z.number().positive(),
  maxPt: z.number().positive(),
  /** most negative letter-spacing allowed before shrinking further, in pt */
  minTrackingPt: z.number().max(0).default(0),
});
export type FitRule = z.infer<typeof FitRuleSchema>;

export const TextElementSchema = RectSchema.extend({
  id: z.string().min(1),
  type: z.literal("text"),
  text: z.string().max(500),
  font: z.enum(FONT_IDS),
  sizePt: z.number().positive().max(1000),
  color: hexColor,
  align: z.enum(["left", "center", "right"]).default("center"),
  /** degrees clockwise around the element's top-left corner (Konva default) */
  rotation: z.number().default(0),
  placeholderKey: z.string().optional(),
  fit: FitRuleSchema.optional(),
});
export type TextElement = z.infer<typeof TextElementSchema>;

export const ImageElementSchema = RectSchema.extend({
  id: z.string().min(1),
  type: z.literal("image"),
  /** storage path in the uploads bucket, resolved to bytes on the server */
  src: z.string().min(1),
  rotation: z.number().default(0),
});
export type ImageElement = z.infer<typeof ImageElementSchema>;

export const ElementSchema = z.discriminatedUnion("type", [TextElementSchema, ImageElementSchema]);
export type DesignElement = z.infer<typeof ElementSchema>;

/**
 * Finished artwork uploaded as a PDF (or PDF-compatible AI). Page 1 is placed
 * edge to edge over trim + bleed, under any designer elements. PNG/JPG/SVG
 * uploads become ordinary image elements instead, so they obey the print area.
 */
export const ArtworkSchema = z.object({
  kind: z.literal("pdf"),
  /** storage path in the uploads bucket: {user_id}/artwork/... */
  path: z.string().min(1),
  name: z.string().max(120),
});
export type Artwork = z.infer<typeof ArtworkSchema>;

export const DesignDocSchema = z.object({
  version: z.literal(1),
  widthMm: z.number().positive(),
  heightMm: z.number().positive(),
  bleedMm: z.number().min(0).max(10),
  printArea: RectSchema,
  background: hexColor.optional(),
  artwork: ArtworkSchema.optional(),
  elements: z.array(ElementSchema).max(50),
});
export type DesignDoc = z.infer<typeof DesignDocSchema>;

export const MM_TO_PT = 72 / 25.4;
export const mmToPt = (mm: number) => mm * MM_TO_PT;
