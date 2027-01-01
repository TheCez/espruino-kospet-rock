# Graphics enhancement modes

`original` keeps the Bangle.js 2 virtual 176×176 coordinate system and maps it
into the centred 240×240 C16 viewport. `enhanced` uses the same virtual metrics
but maps each supported drawing command to physical coordinates before native
rendering, allowing vector primitives to be rasterised at C16 resolution.
`adaptive` uses the whole 240×280 only for a caller explicitly marked
adaptive-safe; otherwise it deliberately falls back to enhanced geometry so a
clock face cannot become an oval.

`src/graphics/enhancement.js` is host-tested command translation. The native
`C16GraphicsMode` module persists validated per-app choices in
`c16.graphics.json`; it does not automatically switch the LCD backend.
Default `g` remains the RAM-bounded RGB444 framebuffer. Direct RGB565 remains
an explicit `C16RGB565` session, so incompatible framebuffer state is never
mixed or silently overwritten.

The compatibility report produces Original, Enhanced and Adaptive 240×280 PPM
fixtures for each corpus app under ignored `out/compatibility/`. A host RGB565
raster now draws rectangles, lines, circles, filled polygons and clipping into
those images. It is deterministic and pixel-tested, but it is not a panel
model: text, encoded Espruino image decoding, bilinear interpolation and
hardware throughput remain incomplete. Original image palettes and metrics are
preserved; no source asset is falsely claimed to gain new visual detail.
