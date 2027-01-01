# Build

```bash
npm ci
tools/check_all.sh          # everything: sources, tests, firmware, checks, and firmware/out/rock_espruino_update.zip
```

It needs [rock-updater](https://github.com/TheCez/rock-updater) next to this folder, and Python with `cryptography` and `unicorn`. Compiler and
Nordic SDK are downloaded into `firmware/build`. The parts on their own:

| Command | What |
| --- | --- |
| `tools/clone_references.sh` | The pinned sources |
| `npm run host-engine`, then `npm test` | The tests, with Espruino's own engine on the computer |
| `npm run compat-report` | Runs 50 Bangle.js 2 apps in the simulator, and makes a gallery in `out/` |
| `tools/build_firmware.sh` | The firmware, in `firmware/out` |
| `npm run upstream-check -- <commit>` | Tries another Espruino without changing anything, and compares sizes |
| `tools/upstream_graphics_harness.sh` | Espruino's own graphics tests |

Moving to a newer Espruino: README, "How it is kept up to date"; by hand: `AGENTS.md`. Never flash a build only because it compiles
(`docs/BOOT.md`), and never the merged image with S140 6.1.1 that Espruino makes by default: the watch has S140 6.0.0.
