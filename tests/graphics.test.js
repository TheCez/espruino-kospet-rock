import test from "node:test";
import assert from "node:assert/strict";
import { rgb565, rgb565Bytes, DirtyRect } from "../src/graphics/rgb565.js";
import { viewportFor, physicalToVirtual } from "../src/graphics/virtual-display.js";
import { enhanceCommands, physicalViewport, resolveRenderMode } from "../src/graphics/enhancement.js";
import { Raster565, bilinear565, blend565, decodeEspruinoImage, pngFromRaster } from "../src/simulator/raster.js";
import { VirtualDisplay } from "../src/graphics/virtual-display.js";

test("RGB565 conversion is big-endian on the ST7789 wire", () => {
  assert.equal(rgb565(255, 0, 0), 0xf800); assert.equal(rgb565(0, 255, 0), 0x07e0); assert.deepEqual(rgb565Bytes(0x1234), [0x12, 0x34]);
});
test("dirty rectangles coalesce primitive updates and reset after flip", () => {
  const dirty = new DirtyRect(); dirty.include(20, 30, 40, 50).include(10, 45, 22, 60);
  assert.deepEqual(dirty.take(), { x: 10, y: 30, width: 31, height: 31 }); assert.equal(dirty.take(), null);
});
test("virtual display mapping preserves aspect, clips bars, and supports native dimensions", () => {
  assert.deepEqual(viewportFor({ width: 240, height: 280 }, "native"), { x: 0, y: 0, width: 240, height: 280, scaleX: 1, scaleY: 1 });
  assert.equal(physicalToVirtual({ x: 120, y: 10 }, { width: 176, height: 176 }), null);
});
test("enhanced graphics transforms primitives but preserves virtual application metrics", () => {
  assert.equal(resolveRenderMode({ defaultRenderMode: "enhanced" }, "clock"), "enhanced");
  assert.equal(resolveRenderMode({ apps: { clock: { renderMode: "adaptive" } } }, "clock"), "adaptive");
  assert.deepEqual(physicalViewport("adaptive", { width: 176, height: 176 }, false), physicalViewport("enhanced", { width: 176, height: 176 }, false));
  const [circle] = enhanceCommands([{ op: "circle", x: 88, y: 88, r: 60 }], "enhanced");
  assert.deepEqual(circle, { op: "circle", x: 120, y: 140, r: 82, renderMode: "enhanced" });
});
test("raster backend produces deterministic RGB565 pixels for primitives and clipping", () => {
  const raster = new Raster565(12, 12); raster.clip = { x1: 2, y1: 2, x2: 9, y2: 9 };
  raster.applyAll([{ op: "fillRect", x1: 0, y1: 0, x2: 5, y2: 5, color: 0xf800 }, { op: "line", x1: 2, y1: 9, x2: 9, y2: 2, color: 0x07e0 }, { op: "fillPoly", points: [3, 8, 5, 4, 7, 8], color: 0x001f }]);
  assert.equal(raster.pixels[0], 0); assert.equal(raster.pixels[2 * 12 + 2], 0xf800); assert.equal(raster.pixels[6 * 12 + 5], 0x001f);
});
test("raster decodes paletted transparency and deterministic image scaling", () => {
  const raster = new Raster565(8, 4); const image = { width: 2, height: 2, buffer: Uint8Array.from([0, 1, 1, 0]), palette: [0, 0xf800], transparent: 0 };
  raster.apply({ op: "image", image, x: 1, y: 1, options: { scale: 2 } });
  assert.equal(raster.pixels[1 * 8 + 3], 0xf800); assert.equal(raster.pixels[1 * 8 + 1], 0);
});
test("upstream packed image headers decode MSB-first palettes and transparency", () => {
  // width=2, height=1, 1bpp + transparent + palette; pixels 0,1
  const packed = String.fromCharCode(2, 1, 0xc1, 0, 0, 0, 0, 0xf8, 0x40);
  const image = decodeEspruinoImage(packed);
  assert.deepEqual([...image.buffer], [0, 0xf800]); assert.equal(image.transparent, 0);
  const raster = new Raster565(3, 2); raster.apply({ op: "image", image: packed, x: 0, y: 0, options: {} });
  assert.equal(raster.pixels[1], 0xf800);
});
test("packed image frames and rotated RGB565 images render selected pixels", () => {
  const framed = String.fromCharCode(1, 1, 1, 0x00, 0x80); // two 1bpp frames
  assert.equal(decodeEspruinoImage(framed, 0xffff, 0, 1).buffer[0], 0xffff);
  const raster = new Raster565(5, 5); raster.apply({ op: "image", image: { width: 1, height: 1, buffer: Uint16Array.of(0xf800) }, x: 2, y: 2, options: { rotate: Math.PI / 2 } });
  assert.equal(raster.pixels[2 * 5 + 3], 0xf800);
});
test("weighted bilinear RGB565 interpolation preserves transparent-source weight", () => {
  assert.equal(bilinear565([0xf800, 0x001f, 0x07e0, 0xffff], 0.5, 0.5).color, 0x8410);
  const onlyRed = bilinear565([0xf800, undefined, undefined, undefined], 0.5, 0.5); assert.equal(onlyRed.color, 0xf800); assert.equal(onlyRed.alpha, 0.25);
  assert.equal(blend565(0xf800, 0x001f, 0.5), 0x8010);
});
test("raster PNG output has a valid PNG signature", () => {
  const raster = new Raster565(1, 1); raster.put(0, 0, 0xf800);
  assert.deepEqual([...pngFromRaster(raster).subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
});
test("custom fonts are column-first MSB-first and PBF glyphs row-major LSB-first, as upstream", () => {
  const display = new VirtualDisplay(8, 8, "native");
  // Upstream custom fonts are column-first, MSB-first. This is a 2x2 glyph A.
  display.setFontCustom(String.fromCharCode(0xd0), 65, 2, 2).drawString("A", 1, 1);
  const raster = new Raster565(8, 8); raster.applyAll(display.commands);
  assert.equal(raster.pixels[1 * 8 + 1], 0xffff); assert.equal(raster.pixels[2 * 8 + 2], 0xffff);
  // Minimal PBF v2: one hash bucket, one glyph A, 2x2 with advance two.
  // PBF glyph bitmaps are row-major, LSB-first (pbf_font.c): bits 0 and 3 = (0,0),(1,1).
  const pbf = String.fromCharCode(2, 2, 1, 0, 0, 0, 1, 2, 0, 1, 0, 0, 65, 0, 0, 0, 0, 0, 2, 2, 0, 0, 2, 0x09);
  const pbfDisplay = new VirtualDisplay(8, 8, "native"); pbfDisplay.setFontPBF(pbf).drawString("A", 1, 1);
  const pbfRaster = new Raster565(8, 8); pbfRaster.applyAll(pbfDisplay.commands);
  assert.equal(pbfRaster.pixels[1 * 8 + 1], 0xffff); assert.equal(pbfRaster.pixels[2 * 8 + 2], 0xffff);
});
test("packed frames match upstream test_graphics_drawImageFrame vectors", () => {
  const packed = String.fromCharCode(8, 8, 1, 0, 0, 1, 1, 2, 2, 4, 4, 1, 1, 2, 2, 4, 4, 8, 8);
  const raster = new Raster565(8, 8); raster.image(packed, 0, 0, { frame: 1 });
  assert.equal(raster.pixels[7], 0xffff); assert.equal(raster.pixels[6 * 8 + 4], 0xffff);
});
