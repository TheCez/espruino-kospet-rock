# C16 Open — hardware test release 1

> **Release 2 (2026-11-14).** Release 1 hung at boot (`docs/INCIDENT_2026-11-13_RELEASE1.md`). This build adds:
> watchdog-first boot with the BTN1+BTN2 combo (patch 0003), no UICR writes, no DCDC, the battery ADC
> mapping, and `dfu()`. The same recovery code is **hardware-verified in C16 Safe**
> (`docs/SAFE_FIRMWARE.md`). Recovery, in order:
> 1. `dfu()` in the Web IDE.
> 2. Hold BTN1+BTN2 until the screen goes dark, keep BTN1, release within 2 s → DfuTarg.
> 3. Battery drain + BTN1 + charger.
>
> The table in Test 16 predates this and is kept for history.

Package: `firmware/out/c16_open_dfu.zip`. The source commit, SHA-256 and verification output are in
`firmware/out/RELEASE.txt` and `firmware/out/SHA256SUMS`. The commit is also shown on the watch
under Hardware Test → 13 Firmware info.

**Nothing in this image has run on a real watch yet.** Every result below is unverified until you
record it. Mark each item PASS / FAIL / NOT TESTED.

Controls: **BTN1** (D26) opens the launcher from a watch face and goes back on menus and tests.
**Holding BTN1 for 1.5 s** reloads to the watch face (native). **BTN2** is D46. Touch selects.

---

## Test 1 — DFU installation  ☐ PASS ☐ FAIL ☐ NOT TESTED
- **Before:** keep your working Jeffmer 2v12.917 zip, charge above 50%, and install a DFU app on the
  phone (nRF Connect or nRF Device Firmware Update).
- **Enter the bootloader:**
  - (a) Web IDE connected to the current firmware: `poke32(0x4000051c,1);E.reboot();`
  - (b) Hold the button, reboot, release within 3 s.

  Both come from fanoush's Magic3/Rock notes, which cover the Kospet Rock MOY-NAX3. I have not verified them myself.
- **Expect:** a `DfuTarg` device for about 90 s. Upload `c16_open_dfu.zip`; the app reports success.
- **Failure:** the DFU app rejects the package. Report the exact error text; signature, SoftDevice
  and hw-version checks all match your current packages (see the evidence below).

## Test 2 — First boot  ☐ PASS ☐ FAIL ☐ NOT TESTED
- **Expect:** Espruino splash, then the C16 digital face: `C16` top left, battery % top right, large
  time, date in cyan, steps in orange, black background.
- **Possible alternative:** a recovery menu titled Storage, which means the external flash holds
  non-Espruino data. Choose **Factory Reset** (erases Storage only); the face then appears.
- **Failure:** black screen, noise, frozen splash, or reboot loop. Report what you see, with a photo.
  If the screen is black, check whether the backlight is on and whether `Espruino C16 xxxx` (was `C16 Open xxxx` before 2026-11-15) appears in a
  BLE scan.

## Test 3 — Display  ☐ PASS ☐ FAIL ☐ NOT TESTED
Launcher → Hardware Test → **1. Display & colours**
- **Expect:**
  - Colour bars in this order: red, green, blue, white, black, yellow, cyan, magenta.
  - Four smooth ramps (red, green, blue, grey) and a rainbow hue strip.
  - Fonts 4x6, 6x8, 6x8:2, 12x20 and Vector.
  - An orange rectangle, green disc, blue circle and yellow X.
  - A small square bitmap.
  - A "frame N" counter increasing about 5 times a second.
- **Failure:**
  - Wrong colours (e.g. red shows as blue: byte order or inversion).
  - Banding in the ramps.
  - Image shifted or cut at the top or bottom (row offset).
  - Counter frozen.

  Please send a photo.

## Test 4 — Touchscreen  ☐ PASS ☐ FAIL ☐ NOT TESTED
Hardware Test → **3. Touch**
- **Expect:** taps draw red dots where you touch, drags draw green trails, swipes print the
  direction, and the event count rises.
- **Failure:**
  - No events: report it (likely the IRQ or the 0xFA gesture-enable write).
  - Dots offset from your finger: report how far and in which direction (calibration).

## Test 5 — Buttons  ☐ PASS ☐ FAIL ☐ NOT TESTED
Hardware Test → **4. Buttons** (tap the screen to leave)
- **Expect:** each press increments the BTN1 or BTN2 count with a short buzz, and "now" shows DOWN
  while held.
- **Also check:**
  - Pressing BTN1 on the watch face opens the launcher.
  - BTN1 in any menu goes back.
  - Holding BTN1 for 1.5 s returns to the face from anywhere.

## Test 6 — Graphics  ☐ PASS ☐ FAIL ☐ NOT TESTED
Hardware Test → **2. Graphics & fonts**
- **Expect:**
  - Fonts 6x15 with `Grüße äöü`, plus 14, 17, 22 and 28.
  - A transparent bitmap over stripes, with the stripes visible through it.
  - Two magenta "buf" discs drawn from an offscreen 16bpp buffer.
  - A rotating, scaled bitmap at the right.
  - The current Bangle app mode.
- **Graphics modes:** Settings → **Bangle app mode** (native / original / enhanced / adaptive). Then open
  a sample app (Test 13) and compare. Enhanced is the default. Original is expected to be slow on
  this panel.

## Test 7 — Accelerometer  ☐ PASS ☐ FAIL ☐ NOT TESTED
Hardware Test → **5. Accelerometer**
- **Expect:** WHO_AM_I is 0x11 (SC7A20). Flat on a table, z is about ±1.0 and x, y are about 0.
  Values follow tilt.
- **Report:** WHO_AM_I and the x/y/z values flat face-up and on each edge (to fix axis signs).

## Test 8 — Step counter  ☐ PASS ☐ FAIL ☐ NOT TESTED
Hardware Test → **6. Steps**; walk 20 steps.
- **Expect:** roughly 20 steps counted, step events rise, and the face's step count updates.

## Test 9 — Vibration  ☐ PASS ☐ FAIL ☐ NOT TESTED
Hardware Test → **7. Vibration**, then tap.
- **Expect:** a 300 ms buzz, then the motor stops; the result shows `{"played":true}`.
- **Failure:** no buzz, or the motor doesn't stop. If it keeps running, hold BTN1 for 1.5 s; the
  motor is switched off on reload.

## Test 10 — Battery  ☐ PASS ☐ FAIL ☐ NOT TESTED
Hardware Test → **8. Battery & charging**
- **Record:** percent, Battery V, ADC raw, VDD, Pin V and batFullVoltage, both on and off the
  charger. Charging should flip to YES on the charger.
- **If you have a multimeter:** measure the battery voltage, then run
  `require("C16Battery").calibrate(<volts>)` in the IDE and send the before/after values.
- **Expect:** percent stays within 0–100. The 105% Jeffmer value came from an unbounded formula
  (see `docs/EXISTING_FIRMWARE_REUSE.md`).

## Test 11 — Watch faces  ☐ PASS ☐ FAIL ☐ NOT TESTED
- **Expect:** tap the face to switch between digital and analog (the dial must be round). The time
  updates every minute and the face redraws when the screen wakes.

## Test 12 — Application launcher  ☐ PASS ☐ FAIL ☐ NOT TESTED
- **Expect:** BTN1 opens the launcher with Clock, installed apps, Hardware Test, Settings and About.
  Scroll by drag or swipe. Clock returns to the face.

## Test 13 — Bangle.js applications  ☐ PASS ☐ FAIL ☐ NOT TESTED
Settings → **Install sample apps** writes five apps to Storage. They then appear in the launcher:

| App | Exercises | Expect |
|---|---|---|
| Sample Clock | widgets, setUI clock, timer, locale | digital time in the viewport |
| Sample Graphic Face | polygons, transformVertices, 1 s timer | analog face with a moving second hand |
| Sample Touch Paint | drag events, setUI back | drag paints; tapping the top bar changes colour |
| Sample Storage Counter | Storage JSON | tap +1; the value survives reboot and re-open |
| Sample Level | accel events, timers | green bubble moves with tilt |

- **Expect:** BTN1 (or the back gesture) exits each app to the face or launcher. These are Bangle.js
  2-style 176×176 apps drawn through C16Smart.
- **Report:** which apps fail, the error text from the IDE console, and a photo.

## Test 14 — Storage  ☐ PASS ☐ FAIL ☐ NOT TESTED
Hardware Test → **9. Storage**
- **Expect:** free space of several MB (8 MB SPI flash), file count, `Write/read 1KB PASS`,
  `JSON PASS`. Reboot and confirm the sample apps are still installed.

## Test 15 — Bluetooth  ☐ PASS ☐ FAIL ☐ NOT TESTED
Hardware Test → **10. Bluetooth**
- **Expect:** an address is shown. A phone or PC scan finds `Espruino C16 xxxx` (was `C16 Open xxxx` before 2026-11-15); connecting from the
  Espruino Web IDE flips Connected to YES and the face shows a blue dot.
- **In the IDE:** run `C16BOOT` (boot stages, all `:ok`), `E.getBattery()`, `Bangle.getAccel()`.
- **App install:** upload a single file with the Web IDE (Storage tab). The official Bangle App Loader
  is untested with this board ID.

## Test 16 — Recovery  ☐ PASS ☐ FAIL ☐ NOT TESTED
| Situation | Action | Basis |
|---|---|---|
| App misbehaves | Hold BTN1 1.5 s → reload to the face | native Bangle code, compiled; unverified |
| JS stuck in a loop | Keep holding BTN1 (JS is interrupted after a further 0.5 s) | native, compiled; unverified |
| Firmware hard-frozen | Hold BTN1+BTN2 together about 5 s → watchdog reset | native watchdog (5 s, not kicked while both are held), compiled; unverified |
| Bad boot / reinstall | Hold the button, attach the charger, release quickly → `DfuTarg` → upload a zip | fanoush's notes; independent of this firmware |
| Bad Storage | Hold BTN1 > 3 s during boot → recovery menu (Clean Boot / Factory Reset) | upstream Bangle, compiled; unverified |

---

## Package evidence (all checked by `tools/verify_dfu.py` during the build)
- The application-only package needs SoftDevice S140 6.0.0, 6.1.1 or 6.1.0 (`sd_req` 0xA9/0xB6/0xAE)
  and hw-version 52, signed with Espruino's default DFU key. Your Jeffmer 2v10 ROCK zip and fanoush's
  2v21 Magic3 zip use exactly the same contract and key (verified).
- The image spans `0x26000..` up to the community bootloader at `0xF8000`, and its size equals the
  ELF flash span. The SoftDevice, bootloader, UICR and MBR are not written.
- **Residual risk:**
  - The bootloader's exact behaviour (single-bank vs dual-bank) for a 417 KB app has not been
    verified on the device.
  - The firmware's start-up on real hardware is untested.
  - Your old Storage stays in internal flash; this firmware uses the external SPI flash.
