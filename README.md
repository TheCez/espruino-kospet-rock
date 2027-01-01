# C16 Open

[Espruino](https://www.espruino.com) for the Kospet Rock (Hopofit C16, nRF52840), with a compatibility layer that runs many Bangle.js 2 apps.

> Unofficial. Not made, endorsed or supported by Espruino (Pur3 Ltd), Kospet or Hopofit; names only say what this works with.
> Please don't ask Espruino for support. Flashing can make a watch unusable: at your own risk.

- `firmware/board`, `firmware/patches`, `firmware/native`, `firmware/runtime`: what is added to a pinned upstream Espruino
- `src`, `tests`, `tools`: app conversion, simulator and checks, on the computer
- `BUILD.md` how to build, `HARDWARE.md` and `docs/` the details, `COMPATIBILITY.md` what works

The firmware is an application-only DFU package for the Rock's Espruino bootloader and S140 6.0.0. Never flash an Espruino image merged with
S140 6.1.1. Heart rate is for hobby use, not medical.

Much of the Rock's hardware knowledge comes from [jeffmer's WatchApps](https://github.com/jeffmer/WatchApps),
[fanoush's notes](https://github.com/fanoush/ds-d6) and [Kaoron's watchapps](https://gitlab.com/ddelemeny/watchapps). Thank you!

Licence: MPL-2.0, see `LICENSE`; other people's code and notices in `THIRD_PARTY.md` and `firmware/NOTICES.txt`.
