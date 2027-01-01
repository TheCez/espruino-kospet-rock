# Architecture

Host tools ingest pinned BangleApps metadata, transform source before it reaches the watch, then assemble a transactional storage package. The runtime exposes an honest C16 `Bangle` capability set rather than claiming to be Bangle.js 2 hardware. A virtual app display defaults to 176×176 `fit` within the 240×280 panel; physical input is inverse-mapped, and the 20-pixel top/bottom bands are not delivered to an imported app.

`src/compat` owns API adaptation; `src/graphics` owns virtual/physical coordinates; `src/sensors` owns pluggable providers; `src/installer` owns atomic staging and quarantine; `src/simulator` is host-only. Firmware board data is isolated under `firmware/` and is not an installation artifact.

The first runtime slice has automated tests for transform, mapping, sensor shape, package staging, quarantine, and screenshot serialization. It does not execute arbitrary third-party app code in the host process.
