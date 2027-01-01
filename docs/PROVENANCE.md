# Provenance and license decisions

| Source | Pinned revision | License evidence | Use in C16 Open |
| --- | --- | --- | --- |
| Espruino | `1bc4ba13848e45c010261e36b713dac5d20d0b9c` | MPL-2.0 | build/API reference; board seed is clean-room; host packed-image/PBF format follows documented upstream parser behavior without copying font assets |
| BangleApps | `9ba777b8f6c257157c461e5d7b3ef41a5b2a0c24` | repository LICENSE present | metadata/app corpus reference; no app code copied |
| BangleApps widgets (widbat 0.13, widbt 0.10, widlock 0.09) | `9ba777b8f6c257157c461e5d7b3ef41a5b2a0c24` | MIT (repository LICENSE, (c) 2019 Gordon Williams, Pur3 Ltd) | copied verbatim into `firmware/runtime/C16Widgets.js`, installed into an empty Storage |
| EspruinoDocs | `61aa58798fd6462118201dc0c322527ada957036` | MIT stated in LICENSE | API/build reference |
| WatchApps | `d8dff30062ebdb14a727d5340129a68471f069eb` | MIT (LICENSE, (c) 2019 Gordon Williams, Pur3 Ltd) | pin/behavior evidence; `firmware/runtime/C16Safe.js` reuses the ST7789 init command sequence from `apps/main/lcd.js` (data table, re-expressed) |
| DaFlasherFiles | `df2a5e2d99fe3dbf4c4ebff4414e0c0189f38550` | GPL file present | recovery research only |
| EWatches | `da9ae4fd98390923eb88a2cf8f15411f053f93bb` | MIT | research only |
| Kaoron watchapps (gitlab.com/ddelemeny/watchapps) | `cff01d2d03bb9c520be75b8a54b2c435d1da5c2b` | MIT (LICENSE, (c) 2023 Damien de Lemeny) | `C16Safe.js` HX3603 enable/disable register values and the 0xA0 phase read follow its `apps/main/hrs.js` (same values as the vendor SDK defaults); D7 = I2C sensor power. Code rewritten, not copied; its `LEDSEL_HRS` ReferenceError is not reproduced |
| ds-d6, HRS3603 reference, Magic3_DaFit, eucWatch | see manifest | no top-level license found | inspection only; no copied code (HRS3603 SDK: register order/values cross-checked only) |

The only runtime dependency is `esbuild` 0.25.9, pinned in `package-lock.json`; it transforms app source at build time. No vendor code or proprietary HR algorithm has been imported.

## Host engine (2026-11-13)

- `tools/host-espruino/C16_BANGLE2_LINUX.py` is derived from upstream `boards/BANGLEJS2_LINUX.py` (MPL-2.0, pinned revision above). Changes: fixed upstream `DDUMP_IGNORE_VARIABLES` typo, added the real BANGLEJS2 font set, PBF/antialias/Unicode, and `SPIFLASH_BASE` (JsVar type layout parity). It is only copied into a disposable upstream worktree; the resulting binary (`out/host-espruino/espruino`) is not distributed.
- Packages may bundle EspruinoDocs `modules/*.js` (MIT) at packaging time, mirroring the App Loader's module resolution. Nothing is copied into this repository.
- `tests/fixtures/engine-fonts.json` holds CRC32 checksums and metrics produced by upstream Espruino font code (regression goldens; no glyph data).

## E.compiledC support (2026-11-16)

- `tools/compile_c_apps.mjs` and `firmware/runtime/C16CompiledC.js` are our own implementation of the documented compiledC approach: position-independent Thumb code, one blob with an entry table, and `E.nativeCall(offset, signature, bin)`. `gfwilliams/EspruinoCompiler` has no licence file and was **inspected only** (approach and flags); no code was copied.
- The compiled C sources are the `E.compiledC` blocks of the pinned BangleApps apps (MIT, see `references/REVISIONS.tsv`): cards, geissclk, libqr, synthwave, timeandlife, warpdrive, waternet. `cards` and `libqr` compile Richard Moore's QRCode (github.com/ricmoo/QRCode, MIT, derived from Project Nayuki's; `cards/qrcode.js` says so, `libqr/lib.js` doesn't, but 311 of its 371 longer lines are the same): notice in `THIRD_PARTY.md`. The binaries are build outputs of that MIT code, compiled with the project's GNU Arm 13.2.1.
- The memory-LCD layout used by the Synthwave/Warp Drive emulation (3 bpp, 68-byte rows, R/G/B in bits 0/1/2) was read from upstream Espruino `libs/graphics/lcd_memlcd.c` (MPL-2.0). It is reimplemented in `lcd_spi_unbuf` (patch 0005), not copied.
- `C16Compat.bas()` media-control HID report map: the bytes from `references/docs/modules/ble_hid_controls.js` (Espruino modules, Gordon Williams). It is the standard USB HID consumer-control descriptor; see that repo's LICENSE (2026-11-16).
| C16 heart-rate estimator and driver (`firmware/native/c16_hrs*`) | our PebbleOS port, `rock-27.1.1` (`hrs3603.c`, `hrs3603_alg.c`) | Apache-2.0 (own work) | Estimator copied unchanged except cosf/sinf; driver rewritten for Espruino. Register values, thresholds and sample flow were read from the stock firmware (facts, no code copied) |
