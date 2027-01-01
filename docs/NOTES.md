# Facts worth knowing before changing something

Start-up and recovery are in `BOOT.md`, pins in `../HARDWARE.md`, origins and licences in `PROVENANCE.md`.

**Where a change belongs,** best first: an option of Espruino; a file of ours (`firmware/board`, `runtime`, `native`); a small patch; never a fork.

**Patches.** Each header has `C16-Patch`, `Purpose`, `Upstream-Files`, `Upstream-Revision`, `Depends`, `Hardware` and `Verify`. `tools/stage_c16.sh`
refuses a patch for another revision. Most likely to conflict: 0001 (`lcd_spilcd.c`, around the flip functions) and 0002 (`jswrap_bangle.c`, the
list of devices chosen by `#ifdef`; upstream has no hook for other boards there).

**Bootloader** at `0xF8000` (Espruino's `nrf5x_dfu`, 2v10 era). It enters update mode if `GPREGRET` is 1, or if the upper button is held at reset and
released within about 2.5 seconds; held longer, it starts the firmware. It feeds a running watchdog but never starts one. It takes application
packages signed with Espruino's default key, hardware version 52, SoftDevice 6.0.0, 6.1.0 or 6.1.1.

**Clock.** `LFCLKSRC` must end up 0 (internal RC). The green heart rate light staying on after a hang only means that D7 was never driven.

**Display.** Espruino draws straight to the panel (`lcd_spi_unbuf`, RGB565), with no copy in RAM. So there is no `g.getPixel` or `g.scroll`, and drawing
is visible while it happens. That RAM gives us 12,000 variables: don't bring a full buffer back.

**App modes** (`C16Smart.js`) for apps made for 176x176. *Original* draws into a buffer and scales it: slow. *Enhanced*, the default, scales each drawing
command; text is measured with the unscaled font, so that layouts stay as on a Bangle.js 2. *Adaptive* also stretches positions to the full height, and is
only for apps marked safe for it; round things must stay round.

**Sensors.** SC7A20 answers 0x11 to WHO_AM_I. CST816S needs 0xFA = 0x11 for its gestures. Battery voltage is 7.0 x `analogRead(D30)`, relative to VDD.

**External flash** that holds something else than Espruino's Storage: the first start shows a recovery menu. *Factory Reset* there erases Storage only.

**Tests** run Espruino's own engine on the computer (`npm run host-engine`), not a copy of it. They say nothing about the real panel, sensors or timing.
