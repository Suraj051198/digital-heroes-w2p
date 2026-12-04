import { describe, expect, it } from "vitest";
import { isInside } from "./constraints";
import { containIn, imageSize, sniffArtwork, unsafeSvgReason } from "./artwork-file";

const png1x1 = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAYAAAC56t6BAAAAEUlEQVR4nGP4z8DwH4QZYAwAX+YH+Q2Kr5wAAAAASUVORK5CYII="),
  (c) => c.charCodeAt(0),
);

describe("artwork upload checks", () => {
  it("sniffs types from bytes, not names", () => {
    expect(sniffArtwork(png1x1)).toBe("png");
    expect(sniffArtwork(new TextEncoder().encode("%PDF-1.7\n..."))).toBe("pdf");
    expect(sniffArtwork(new TextEncoder().encode('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe("svg");
    expect(sniffArtwork(new TextEncoder().encode("hello"))).toBeNull();
    expect(sniffArtwork(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpg");
  });

  it("reads PNG pixel size from the header", () => {
    expect(imageSize(png1x1, "png")).toEqual({ w: 2, h: 3 });
  });

  it("refuses SVGs that reach outside the file", () => {
    expect(unsafeSvgReason('<svg><image href="/etc/passwd"/></svg>')).toMatch(/outside/);
    expect(unsafeSvgReason('<svg><image xlink:href="https://x.y/a.png"/></svg>')).toMatch(/outside/);
    expect(unsafeSvgReason("<svg><script>alert(1)</script></svg>")).toMatch(/scripts/);
    expect(unsafeSvgReason('<svg><use href="#a"/><image href="data:image/png;base64,AAA"/></svg>')).toBeNull();
  });

  it("fits artwork inside the print area keeping its ratio", () => {
    const area = { x: 10, y: 10, w: 190, h: 128 };
    const r = containIn(area, 2 / 3);
    expect(isInside(r, area)).toBe(true);
    expect(r.w / r.h).toBeCloseTo(2 / 3, 2);
  });
});
