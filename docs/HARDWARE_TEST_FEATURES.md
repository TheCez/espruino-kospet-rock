# Hardware test release 1 — feature inventory

Columns:
- **Native:** in the target firmware and connected to its runtime.
- **Compiles:** the native build links with it.
- **Host:** tested on the host (the upstream engine or a package check).
- **Physical:** verified on a Kospet Rock.

At this release nothing is physically verified. "Host" never means "works on the watch".

| Feature | Native | Compiles | Host | Physical | Source |
|---|---|---|---|---|---|
| Espruino runtime 2v29.503 (pinned upstream) | ✓ | ✓ | engine | – | `references/espruino`, `tools/build_firmware.sh` |
| LCD driver ST7789 240×280, offset 24, reset | ✓ | ✓ | – | – | patch 0001 (`lcd_spi_unbuf`), Jeffmer `lcd.js` sequence |
| RGB565 output (65k colours) | ✓ direct, no framebuffer | ✓ | – | – | patch 0001/0002 |
| Display refresh / sleep / wake / backlight D12 | ✓ (idle flush, SLPIN/SLPOUT, upstream backlight) | ✓ | – | – | patch 0002 |
| Touchscreen CST816S (tap, drag, swipe, gestures) | ✓ IRQ D32, 0xFA=0x11 | ✓ | event paths | – | patch 0002 |
| Buttons BTN1 D26, BTN2 D46 | ✓ upstream Bangle | ✓ | simulated | – | board |
| Accelerometer SC7A20 | ✓ init/poll 12.5 Hz | ✓ | – | – | patch 0002, Jeffmer `accel_step.js` |
| Step counter | ✓ upstream `stepcount.c` fed by the SC7A20 | ✓ | – | – | upstream |
| Vibration D6 (active low) + D7 enable | ✓ bounded JS driver, used by `buzz`/`haptic` | ✓ | ✓ (haptics tests) | – | `firmware/runtime/C16Compat.js` |
| Battery % (`E.getBattery`) | ✓ upstream curve + 8-sample average + smoothing | ✓ | diagnostics path | – | patch 0002, board `CUSTOM_GETBATTERY` |
| Charging detection D8 | ✓ `Bangle.isCharging`, `charging` event | ✓ | – | – | board |
| Battery diagnostics/calibration | ✓ | ✓ | ✓ | – | `C16Battery.js` |
| BLE (advertising, Web IDE console) | ✓ upstream | ✓ | – | – | board `BLUETOOTH` |
| External SPI flash Storage 8 MB | ✓ | ✓ | – | – | board `SPIFLASH` |
| Storage API / app loading via `load()` | ✓ upstream | ✓ | ✓ | – | upstream |
| Launcher, digital + analog faces, settings | ✓ embedded (Storage-independent) | ✓ | ✓ 240×280 renders | – | `C16Launcher.js` |
| C16 Hardware Test (14 screens) | ✓ embedded | ✓ | ✓ all screens run | – | `C16HWTest.js` |
| Bangle.js 2 UI (`E.showMenu`/`setUI`/prompts/scroller) | ✓ Bangle.js 2 variants | ✓ | ✓ | – | patch 0002 |
| Graphics: primitives, fonts (4x6…28, Vector, 6x15/12x20 Latin-1) | ✓ upstream | ✓ | 88/88 upstream tests | – | upstream |
| PBF fonts | ✓ compiled | ✓ | ✓ (real BangleApps PBF) | – | needs a `.pbf` installed |
| Images: palettes, transparency, rotation, scaling, offscreen buffers | ✓ upstream | ✓ | ✓ | – | upstream |
| C16Smart Original/Enhanced/Adaptive | ✓ applied at app load | ✓ | ✓ | – | `C16Smart.js`, `C16Compat.js` |
| Sample Bangle apps (5) | ✓ installed into Storage on request | ✓ | ✓ run under C16Smart | – | `C16Apps.js` |
| Boot-stage diagnostics `C16BOOT` | ✓ | ✓ | ✓ | – | `C16Compat.js` |
| Watchdog (5 s) and button recovery | ✓ upstream | ✓ | – | – | upstream |
| Widgets | upstream loader only; no C16 widgets | ✓ | – | – | – |
| Heart rate (HRS3603?) | ✗ disabled, unverified sensor | – | – | – | README.md |
| SpO₂ | ✗ | – | – | – | – |
| GPS / compass / barometer | ✗ none on C16; `set*Power` returns false | ✓ | – | – | `C16Compat.js` |
| App Loader (BangleApps) install | ✗ untested with board `C16_OPEN` | – | packaging only | – | – |

Known limitations (by design, this release):
- The display is unbuffered: drawing is visible, there's no `g.getPixel`/`g.scroll`, and Original mode
  is slow.
- `E.getBattery` scale is uncalibrated (one multimeter reading needed).
- Accelerometer axis orientation is unverified.
- Upstream menus use the full 240×280 `appRect`. They were only checked at 176×176 on the host.
