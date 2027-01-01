# Build

```bash
bash tools/clone_references.sh
npm install --no-audit --no-fund
npm test
npm run host-gate
bash tools/build_firmware.sh
```

`npm run host-gate` writes `out/launcher-preview.ppm`, a 240×280 simulated screenshot. `npm test` includes a 50-app BangleApps recursive-package/install and constrained-execution corpus, graphics/dirty-region tests and haptic-controller tests. Neither is target-parser or device proof. `tools/build_firmware.sh` builds in a disposable worktree, provisions GNU Arm 13.2.1 plus Nordic SDK 15 locally, and emits an application-only `.hex`/`.bin`, memory reports, log, and checksums under `firmware/out/`.

`bash tools/check_all.sh` does all of it, and makes Rock Updater's file, `firmware/out/rock_espruino_update.zip`; it needs
[rock-updater](https://github.com/TheCez/rock-updater) next to this folder, and Python with `cryptography` and `unicorn`.

Never use the upstream-default merged S140 6.1.1 output on this watch: it has S140 6.0.0.
