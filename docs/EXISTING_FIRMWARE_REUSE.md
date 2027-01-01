# Existing firmware reuse matrix

References: **Jeffmer** = `references/jeffmer` (WatchApps, MIT; `apps/main` is the ROCK/Magic3
runtime, `main.js` selects ROCK by `process.env.BOARD`), **fanoush** = `references/fanoush`
(`espruino/DFU/Magic3/README.md` covers the Kospet Rock/C16; no license file, so inspection
only), **eucWatch** = `references/eucwatch` (`dated/Magic/init/init.js`; no top-level license,
inspection only). Jeffmer's and eucWatch's runtimes are JS drivers on a plain nRF52840 Espruino.
C16 Open reuses their *hardware sequences* inside upstream's native Bangle code. No JS was copied.

Status columns: N = in native firmware source, C = compiles, H = host-tested, P = physically verified.

| Component | Working reference | C16 Open implementation | N | C | H | P |
|---|---|---|---|---|---|---|
| LCD ST7789 240×280, RGB565 | Jeffmer `lcd.js` (lcd_spi_unbuf, COLMOD 5, invert, rowstart 24, reset pulse) | patch 0001: same init table/offset/reset in upstream `lcd_spi_unbuf`; patch 0002 makes it Bangle's internal display (init, idle flush, sleep/wake) | ✓ | ✓ | – | – |
| Backlight D12 | Jeffmer `lcd.js` (active high, PWM) | board `pin_bl`; upstream Bangle backlight | ✓ | ✓ | – | – |
| Touch CST816S 0x15, IRQ D32, RST D39 | Jeffmer `cst816s.js` (reset, 50 ms, 0xFA=0x11, falling edge) | patch 0002: native IRQ watch + upstream CST816S reader; 0xFA=0x11; calibration 240×280 | ✓ | ✓ | – | – |
| Buttons D26 (BTN1, home), D46 (BTN2, pull-down) | fanoush pinout; Jeffmer `main.js` | board + upstream Bangle button handling | ✓ | ✓ | – | – |
| Accelerometer SC7A20 0x18, INT D16 | Jeffmer `accel_step.js` registers | patch 0002: native init/poll/off at 12.5 Hz, ±4 g → upstream step counter, accel/twist events | ✓ | ✓ | – | – |
| Vibration D6 (active low), enable D7 | Jeffmer `main.js` (D6); fanoush/eucWatch (D7=1) | `C16Compat` bounded JS haptics; D7 driven high | JS | ✓ | ✓ | – |
| Battery D30, charging D8 (active low) | Jeffmer/eucWatch `7.0×analogRead` (ratiometric to VDD) | upstream curve via `ESPR_BATTERY_FULL_VOLTAGE=0.6`, `CUSTOM_GETBATTERY`, 8-sample average + smoothing, `C16Battery` diagnostics/calibration | ✓ | ✓ | partial | – |
| SPI flash 8 MB (D17/19/20/21/22/23) | fanoush SPIFLASH builds | board `SPIFLASH`, Storage at 0x60000000 | ✓ | ✓ | – | – |
| BLE / DFU | fanoush bootloader at 0xF8000; Espruino default DFU key (verified on both community zips) | upstream BLE; signed app-only DFU zip; `tools/verify_dfu.py` | ✓ | ✓ | ✓ (package) | – |
| UI (menus, setUI) | Jeffmer `menu.js`/`setui.js` (custom) | upstream Bangle.js 2 `E.showMenu`/`setUI` variants selected for C16 (patch 0002) + `C16Launcher` | ✓ | ✓ | smoke | – |
| HR sensor 0x44 | none working | disabled | – | – | – | – |

Battery: Jeffmer's widget shows 105% on the user's Rock. `E.getBattery()` there is
`floor((7.0·analogRead(D30) − 3.7)·200)` with no upper bound, so any reading ≥ 4.225 V gives ≥ 105%
(a full or charging battery, or a 7.0 factor that overstates voltage). `analogRead` is ratiometric to
VDD (SAADC gain 1/4, ref VDD/4), so the factor bundles the unknown divider ratio and VDD. One
multimeter measurement is needed (see `docs/HARDWARE_TEST_RELEASE.md`).
