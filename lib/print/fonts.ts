import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { FontId } from "@/lib/design/schema";

/**
 * The same TTF files are used by the designer (CSS @font-face from /fonts),
 * the PDF renderer and the PNG renderer, so approved = printed.
 * next.config.ts includes public/fonts in the serverless bundle.
 */
export const FONT_FILES: Record<FontId, string> = {
  "Inter-Regular": "Inter-Regular.ttf",
  "Inter-Bold": "Inter-Bold.ttf",
  "Oswald-Bold": "Oswald-Bold.ttf",
};

export { SUBSET_SAFE } from "./font-policy";

const cache = new Map<FontId, Uint8Array>();

export function fontPath(id: FontId): string {
  return path.join(process.cwd(), "public", "fonts", FONT_FILES[id]);
}

export async function loadFont(id: FontId): Promise<Uint8Array> {
  const hit = cache.get(id);
  if (hit) return hit;
  const bytes = new Uint8Array(await readFile(fontPath(id)));
  cache.set(id, bytes);
  return bytes;
}
