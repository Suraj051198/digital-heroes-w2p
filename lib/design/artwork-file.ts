/**
 * Sniff uploaded artwork by its bytes (never trust the file name or MIME type)
 * and read pixel sizes straight from PNG / JPEG headers.
 */

export type ArtworkKind = "png" | "jpg" | "svg" | "pdf";

export function sniffArtwork(b: Uint8Array): ArtworkKind | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  const head = new TextDecoder("utf-8", { fatal: false }).decode(b.slice(0, 1024)).replace(/^\uFEFF/, "").trimStart();
  if (head.startsWith("%PDF-")) return "pdf"; // PDF, and AI files saved "PDF compatible"
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head)) return "svg";
  return null;
}

export function imageSize(b: Uint8Array, kind: "png" | "jpg"): { w: number; h: number } | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (kind === "png") {
    if (b.length < 24) return null;
    return { w: dv.getUint32(16), h: dv.getUint32(20) };
  }
  // JPEG: walk the segments to the first start-of-frame marker
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    const len = dv.getUint16(i + 2);
    const isSof = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isSof) return { h: dv.getUint16(i + 5), w: dv.getUint16(i + 7) };
    i += 2 + len;
  }
  return null;
}

/**
 * SVGs are rasterised on the server, so refuse anything that could reach
 * outside the file: external links/images, entities, scripts.
 */
export function unsafeSvgReason(svg: string): string | null {
  if (/<!ENTITY/i.test(svg)) return "SVG entities are not allowed.";
  if (/<script/i.test(svg)) return "SVG scripts are not allowed.";
  if (/(?:xlink:)?href\s*=\s*["']\s*(?!data:|#)/i.test(svg)) return "SVG links to outside files. Embed images or convert text to outlines.";
  if (/url\(\s*["']?\s*(?!data:|#)/i.test(svg)) return "SVG references outside files in CSS.";
  return null;
}

/** Largest rectangle with this aspect ratio that fits in `area`, centred. */
export function containIn(area: { x: number; y: number; w: number; h: number }, ratio: number) {
  let w = area.w;
  let h = w / ratio;
  if (h > area.h) {
    h = area.h;
    w = h * ratio;
  }
  const r = (n: number) => Math.floor(n * 100) / 100; // round down so it never pokes out
  return { x: r(area.x + (area.w - w) / 2) + 0.01, y: r(area.y + (area.h - h) / 2) + 0.01, w: r(w) - 0.02, h: r(h) - 0.02 };
}
