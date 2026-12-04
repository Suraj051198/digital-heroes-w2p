import type { FontId } from "@/lib/design/schema";

/**
 * Fonts that pdf-lib can subset without corrupting them (proved by
 * subset.test.ts). Inter's subset comes out with truncated glyph data, so it
 * is always embedded whole. Subsetting keeps per-row CSV PDFs small.
 */
export const SUBSET_SAFE: Record<FontId, boolean> = {
  "Inter-Regular": false,
  "Inter-Bold": false,
  "Oswald-Bold": true,
};
