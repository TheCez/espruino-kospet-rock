# Build

```bash
bash tools/clone_references.sh
npm install --no-audit --no-fund
npm test
npm run host-gate
bash tools/build_firmware.sh
```

`npm run host-gate` writes `out/launcher-preview.ppm`, a 240×280 simulated screenshot. `npm test` includes a 50-app BangleApps recursive-package/install and constrained-execution corpus, graphics/dirty-region tests and haptic-controller tests. Neither is target-parser or device proof. `tools/build_firmware.sh` builds in a disposable worktree, provisions GNU Arm 13.2.1 plus Nordic SDK 15 locally, and emits an application-only `.hex`/`.bin`, memory reports, log, and checksums under `firmware/out/`. The latest compile reports 331,400 B text, 664 B data and 132,996 B BSS.

The review-only S140 6.0.0 merged HEX is not approved for flashing: bootloader settings, signature requirements, RAM-base compatibility, and this C16 target's real hardware remain unverified. Never use the upstream-default merged S140 6.1.1 output on this device.
