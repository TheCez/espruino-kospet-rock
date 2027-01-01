# C16 Safe — minimal bring-up firmware

Package: `firmware/out-safe/c16_safe_dfu.zip`. Build: `C16_BOARD=C16_SAFE bash tools/build_firmware.sh`.
Identity, hashes and the DFU check are in `firmware/out-safe/RELEASE.txt` and `SHA256SUMS`.

**Hardware status (2026-11-14):** `bb022ee` booted on the user's Rock. Display, frame, BLE/Web IDE, battery ADC and all DFU paths pass. D7 (LEDs off) and the full-panel blank were added after that test. Below, "binary-checked" means the compiled ELF was
disassembled and compared. "Verified" means it was seen working on your watch.

## Why this image is shaped this way

It copies the configuration of the firmwares that boot on this watch: eucWatch `EW_ROCK.py` (2v14),
and Jeffmer's 2v10–2v12 ROCK images, including the 2v12.917 rockbuf now running on the watch. Those
are plain nRF52840 Espruino builds with SPI-flash Storage and BTN1/BTN2, and **no** Bangle.js native
drivers. On top of that it adds only the watchdog-first recovery.

| Item | C16 Safe | Jeffmer 2v12 / eucWatch 2v14 Rock | Evidence |
|---|---|---|---|
| LF clock | internal RC (`LFCLKSRC=0`) | RC | binary-checked: `main+0x82` stores r4=0 |
| Watchdog | started first in `jshInit` (5 s) | not started early | binary-checked: `main+0x0` writes CRV `0x28000` and starts it |
| BTN1+BTN2 combo | every kick path ignored while both are held | — | binary-checked: `jshKickWatchDog` tests pins 26 and 46 |
| UICR writes | none (`ESPR_REGOUT0_1_8V`, no NFCT flag) | none | binary-checked: no NVMC/UICR literal anywhere |
| DCDC | off (LDO) | EW_ROCK: on | deliberately off: LDO always works |
| Storage | SPI flash `0x60000000`, 4 KB pages, 8 MB | SPI flash | board file |
| BLE bonding (FDS) | 2 pages below the bootloader | same (upstream default, EW_ROCK `FDS_VIRTUAL_PAGES=2`) | upstream `app_config.h`; on error upstream erases and retries, no reboot loop |
| Display | JS-driven `lcd_spi_unbuf`, Jeffmer `lcd.js` init sequence, 8 MHz SPI | JS-driven, 32 MHz | `firmware/runtime/C16Safe.js` |
| Touch, accelerometer, HR, motor | JS drivers on a **hardware page**, started only after the status screen is up; every I2C error is caught and shown | JS drivers | software I2C D14/D15 200 kHz (as Jeffmer). Touch CST816S: IRQ on touch/gesture, never deep sleep, so touch wakes the screen. Accel SC7A20 polled at 4 Hz. HR: ID read at start, LEDs only on long press, ID 0x23 required, off after 60 s. Motor: bounded 80 ms pulse on double tap |
| Bangle.js API | **not present** | JS | |
| Battery ADC | D30 = AIN6 mapped (all AIN0–7 per the nRF52840 datasheet) | mapped | without it `analogRead(D30)` is NaN (review finding; also fixed in `C16.py`) |
| DFU contract | app-only, S140 6.0.0/6.1.1/6.1.0, hw 52, Espruino key | same | `tools/verify_dfu.py` |

Build gates (refuse to produce a zip): `ESPR_LSE_ENABLE` or `CONFIG_NFCT_PINS_AS_GPIOS` present; the
watchdog start not ahead of the clock start in `main`; any NVMC reference in `main` (the UICR write
path). The previous broken release would fail two of these.

## Install (only from a working DfuTarg)

1. Keep `espruino_2v12.917_rockbuf.zip` as a fallback.
2. Enter DfuTarg from the firmware currently running (Jeffmer): in the Web IDE run
   `poke32(0x4000051c,1);E.reboot();`. **Verified** with your watch: this is the bootloader's
   GPREGRET path, disassembly `0xf828c`.
3. Upload `c16_safe_dfu.zip` with nRF Connect or the nRF DFU app.

## What to expect on first boot

- If 2v29 cannot read Jeffmer 2v12's Storage, it **erases the 8 MB SPI flash before any JS runs**
  (upstream `jsinteractive.c:874`). The screen stays black for up to about a minute while it does.
  The watchdog is kicked throughout the erase. Your Jeffmer apps in Storage are lost (they are
  reinstallable). Wait at least 2 minutes before judging a black screen.
- If the old Jeffmer Storage survives (likely: Bangle.js upgrades from 2v12 keep Storage), Jeffmer's
  `.boot0`/`.bootcde` run first and fail harmlessly (its display driver needs a function this build
  lacks). Its `.boot0` switches the watchdog to manual kicking. C16 Safe then re-arms auto-kick and
  clears every timer and watch Storage code left, before it takes the display. This was found in
  review and is now host-tested with Jeffmer's real `boot0.js` (`tests/safe-firmware.test.js`).
- Then the status screen: `C16 SAFE`, Espruino version, build, time, battery volts, BLE address,
  the `.boot*` files present in Storage, and the recovery instructions.
- The backlight turns off after 30 s. BTN1 or BTN2 wakes it.
- **Hardware page:** BTN1 (screen on) or a left/right swipe switches between status and hardware.
  - It shows touch and accel chip IDs (touch `id b4/b5`, accel `id 11`, HR `id 23 HRS3603` expected).
  - The last gesture and finger position: draw with your finger and red dots trace it, which checks the corners.
  - Live accelerometer X/Y/Z in g: flat on a table, Z should read about +1.00 or -1.00.
  - Double tap buzzes 80 ms. A long hold starts HR for 60 s (wear the watch, keep still). It shows the raw value, then about 5 s later a `~bpm` estimate. A second long hold stops it.
  - With the screen off, a touch should wake it (the touch chip stays in standby).
- **Web IDE reports** (to screenshot or copy and send; the panel has no framebuffer to capture):
  - `report()` prints one JSON line: chip IDs, last gesture and x/y, accel X/Y/Z in g, HR raw/bpm, battery, charging, reset reason, free memory.
  - `sensorLog(20)` prints that line twice a second for 20 s (move the watch, touch the screen while it runs).
  - `sensorLog(30, true)` does the same with HR on (wear the watch, keep still); HR switches off at the end.
  - `hrLog(20)` prints every raw HR sample (25/s) for 20 s, used to tune the bpm estimate on real wrist data.
  - `touchMode(true)` switches touch to drag mode (finger tracked at 20 Hz while down; red trail on the hardware page). `touchMode(false)` goes back to gestures only (the default).
- BLE name `C16 Safe xxxx`. The Web IDE connects as usual.

## Getting back to DfuTarg

| Method | When it works | Status |
|---|---|---|
| Web IDE: `dfu()` (same as `poke32(0x4000051c,1);E.reboot()`) | JS console reachable | **verified on the watch** (2026-11-14) |
| Hold BTN2 3 s (BTN1 not held) | status screen running | **verified on the watch** |
| Hold BTN1+BTN2 → watchdog reset within 5 s → keep BTN1 until the screen goes dark, release within 2 s | firmware running or hung after the watchdog started | **verified on the watch** (combo reset → DfuTarg) |
| Any hang during boot → automatic reset within 5 s → hold BTN1 at reset, release within 2 s | firmware hung early | binary-checked, unverified on the watch |
| Hold BTN1 through the bootloader (> 2.5 s) | `.bootcde` misbehaves | upstream `main.c:34` skips only `.bootcde`/saved image. **`.boot0`–`.boot3` still run** (`jsflash.c:1427`); C16 Safe re-arms the watchdog and takes over after them |
| Hold BTN1, power up from a dead battery, release about 1 s after the green LEDs light | everything else failed | **verified** by you (2026-11-14), timing-sensitive |

## Please report

PASS or FAIL for each item, plus a photo of the screen:
1. Status screen appears. If it doesn't, say how long the screen stayed black.
2. Colours and position: green title, white time, not shifted or cut off.
3. Battery value, both on and off the charger.
4. The BLE name shows up in a scan, and the Web IDE connects.
5. `dfu()` from the IDE gives DfuTarg; then re-flash C16 Safe the same way.
6. BTN2 held 3 s gives DfuTarg.
7. BTN1+BTN2 combo: the watch resets, and DfuTarg when releasing within 2 s.

Only after 1–5 pass do we add features back, one per release (touch, then the accelerometer, then the
Bangle UI).
