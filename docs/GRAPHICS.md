# C16 graphics architecture

**Native display (since 2026-11-13):** Bangle's internal `g` is upstream `lcd_spi_unbuf`,
direct RGB565 to the ST7789 with no framebuffer, which is what Jeffmer's working ROCK runtime uses
(patches 0001/0002). It provides 65,536 colours and gives 0 bytes of framebuffer RAM, which is why
`variables` rose from 7000 to 12000 (Bangle.js 2 parity). Trade-offs are inherent to an
unbuffered panel: no readback (`g.getPixel`), no `g.scroll`, and drawing is visible while it happens.
Apps that need flicker-free drawing use `Graphics.createArrayBuffer` themselves, as on Bangle.
The earlier buffered 4bpp `LCD_SPI` default (Mac-16 palette, RGB444) and the opt-in `C16RGB565`
session were removed. Neither path was ever flipped to the panel by the Bangle code, and the display
now has a single owner. Before this change the firmware never initialised the LCD through Bangle
(`graphicsInternalFlip` compiled to an empty function).

## Upstream graphics capability audit

C16 now enables the same upstream Graphics gates used by Bangle.js 2 for
Unicode (`ESPR_UNICODE_SUPPORT`), PBF fonts (`ESPR_PBF_FONTS`), paletted
images and antialiasing. The Bangle.js 2 built-in 6×15, 12×20, 14, 17, 22 and
28 font wrappers are compiled into the C16 target, so `setFontPBF` and these
font wrappers use upstream Espruino code rather than a C16 replacement. The
native build links at `0x84398` (385132-byte code span). PBF/image output is
compile-tested but not panel-tested.

The host raster decoder now follows upstream `jswrap_graphics.c` packed-image
format: `width,height,bppFlags,[transparent,][little-endian palette],MSB-first
pixel bytes`. It handles the documented indexed palette and transparent-index
cases with regression pixels. It does not yet decode Heatshrink itself: apps
must first use the upstream `heatshrink.decompress` module, exactly as on the
target runtime.

The host renderer also implements frame selection and rotated placement for
the packed-image format. Its Enhanced-only bilinear path blends RGB565 samples
by their weights, normalises RGB channels by source alpha, then composites onto
the destination; transparent samples therefore do not produce black fringes.
Custom fonts use upstream's column-first, MSB-first bitmap layout. PBF glyph
lookup follows `pbf_font.c` for v0-v3 header/hash/offset layouts. These paths
have deterministic pixels in host tests, including a shared vector from
upstream `test_graphics_drawImageFrame.js`.

## Host engine (Phase 2)

Host screenshots and graphics validation run in the pinned upstream
interpreter, built for Linux as an emulated Bangle.js 2 with the real font set
(`npm run host-engine`). Built-in, Vector, PBF and custom fonts, images,
palettes, rotation/scaling and offscreen `Graphics.createArrayBuffer()`
buffers are therefore upstream C, not reimplementations. `src/simulator/engine.js`
installs a package into Storage the way the App Loader does, boots it through
a `.boot0` harness, and captures frames losslessly (verified against
`getPixel`). The older JS rasterizer (`src/simulator/raster.js`) survives only
for the host-gate preview; its custom-font and PBF paths are now pixel-equal to
upstream on real BangleApps fonts.

`tools/upstream_graphics_harness.sh` runs all 44 upstream graphics tests on
both upstream LINUX and the host engine (88/88).

## Render modes (`firmware/runtime/C16Smart.js`)

One Espruino module, embedded in firmware and loaded by the host harness:

- **original**: the app draws into a real 176×176 4bpp Graphics; modified
  regions are blitted, scaled ×240/176, into the 240×240 viewport (letterbox
  keeps the theme background). Colours are the C16 4bpp Mac-16 palette (no
  3bpp ArrayBuffer exists upstream), so 3-bit dithered Bangle art degrades.
- **enhanced**: `g` is a facade over the native-resolution Graphics; all 72
  upstream Graphics methods are forwarded with mapped coordinates, font sizes
  (Vector ×s, bitmap/custom/PBF scale rounded to an integer) and image scale.
  `stringWidth`/`getFontHeight`/`wrapString`/`findFont` are measured with the
  virtual font, so they equal Bangle.js 2 exactly.
- **adaptive**: like enhanced, but positions stretch to 240×280 while radii,
  glyphs and images use the uniform scale, so nothing round becomes oval.
  It applies only to apps marked adaptive-safe; others fall back to enhanced.

Host captures of the 240×280 surface use RGB565 strips converted by upstream
`drawImage`. The surface lives outside the app's 7000-variable C16 budget,
as the device framebuffer does.
