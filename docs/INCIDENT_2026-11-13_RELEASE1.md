# Incident: release a728b78 hangs on the Kospet Rock

**Symptoms (user report):** black screen, no BLE, green HR LEDs on, buttons ineffective, the
button + charger method didn't give DfuTarg.

**Root cause (confirmed in the shipped binary):** the board copied `-DESPR_LSE_ENABLE` from
Bangle.js 2. `main` (inlined `jshInit`) at `0x40884` writes `LFCLKSRC=1` (32 kHz crystal) and then
loops at `0x4088E` until `EVENTS_LFCLKSTARTED`, with no timeout. The Rock has no such crystal:
- Jeffmer's working 2v10 ROCK binary writes `LFCLKSRC=0` (RC) at `0x4BAEE`.
- fanoush's 2v21 Magic3 binary writes `LFCLKSRC=0` at `0x401FC`.
- eucWatch `EW_ROCK.py` omits the flag.

The hang happens before the display, BLE and JS. The HR LEDs are on because D7 is never driven
(the bootloader leaves it the same way), so they are not evidence of HRM code.

**Bootloader (from fanoush `Magic3-bootloader.txt`, decoded and disassembled):** Espruino `nrf5x_dfu`,
2v10 era, at `0xF8000`.
- DFU entry, `0xf828c`: `GPREGRET==1` → DFU. Otherwise it reads BTN1, configured at `0xf8300` as
  P0.26 with a pull-down, active high. If BTN1 isn't held it boots the app. If it is held, it waits
  up to 2560 × ~1 ms; releasing in that window → DFU, still held → boots the app.
- **It never starts the watchdog.** `0xfcd48` (Nordic `nrf_bootloader_wdt`) only kicks a watchdog
  that is already running. There is no CRV write anywhere.
- The previous version of this document said this was a `BUTTONPRESS_TO_REBOOT_BOOTLOADER` build
  that arms a 5 s watchdog. **That was wrong**, and the recovery advice based on it ("BTN1 at the
  ~5 s reset loop") could not work.

Since the app started its watchdog only at the end of Bangle init, the LFXO hang was permanent until
power loss. The user recovered on 2026-11-14 by draining the battery, holding BTN1, attaching the
charger and releasing quickly. The first attempt failed on timing; a short charge restarted the hung
app and needed another drain.

**Third defect:** upstream `nrf_configure_uicr_flags` rewrote UICR REGOUT0 (GPIO voltage) to 3.3 V on
first boot when it was at the default. fanoush's 2v21 does the same, but Jeffmer's 2v10–2v12 and
eucWatch's 2v14 Rock images never do (byte search of all app images). It doesn't affect the BTN1 read,
but it is a UICR write, so it is now disabled (`-DESPR_REGOUT0_1_8V`).

**Secondary defect:** `-DCONFIG_NFCT_PINS_AS_GPIOS` makes SystemInit clear `UICR.NFCPINS` once and
reset. That is harmless (P0.09/P0.10 become GPIOs, unused on the Rock), but it is a UICR write, so
it has been removed.

**Fixes:**
- Patch `0003-c16-early-watchdog` starts the watchdog as the first statement of `jshInit`.
  `jshKickWatchDog` ignores all kicks while BTN1+BTN2 are held.
- Build gates refuse an image unless the watchdog start precedes the clock start in `main`, and
  refuse any NVMC reference in `main`.
- New minimal image `C16_SAFE`: see `docs/SAFE_FIRMWARE.md`.
- Both flags removed from `firmware/board/C16.py`. `tools/build_firmware.sh` now refuses
any build with either flag. The rebuilt `main` writes `LFCLKSRC=r4=0` like the working binaries.
Do not flash anything until the watch is back in DFU.
