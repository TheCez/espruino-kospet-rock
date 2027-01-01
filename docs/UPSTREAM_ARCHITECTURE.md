# Upstream architecture

```
references/espruino  (pristine, pinned by references/REVISIONS.tsv; never edited)
        │ git worktree add --detach <rev>
        ▼
firmware/build/espruino  (disposable)
   + boards/C16_OPEN.py           ← firmware/board/C16.py
   + libs/js/c16open/*.js         ← firmware/runtime/*.js   (JS modules via JSMODULESOURCES)
   + patches (series order)       ← firmware/patches/*.patch
        │ BOARD=C16_OPEN make
        ▼
firmware/out/  (ELF/BIN/HEX, size, patches.txt, SHA256SUMS; git-ignored)
```

Layering rule: upstream feature → JS adapter/module → small patch → fork (avoid).

| Layer | Files |
|---|---|
| Board config | `firmware/board/C16.py` |
| JS adapters (Bangle.js 2 compat, launcher, RGB565, graphics modes) | `firmware/runtime/*.js` |
| Native patches (2) | `firmware/patches/series` + patches |
| Host tooling (independent of firmware) | `src/installer`, `src/compat`, `src/simulator` |

Tools: `tools/stage_c16.sh <tree>` (reset + stage + apply, loud failures), `tools/build_firmware.sh` (pinned build), `tools/upstream_check.sh` (`npm run upstream-check`).

Patch header fields (mandatory): `C16-Patch`, `Purpose`, `Upstream-Files`, `Upstream-Revision`, `Depends`, `Hardware`, `Verify`. Order = `series`. `stage_c16.sh` refuses a patch whose `Upstream-Revision` differs from the tree (unless upgrade-testing) and runs `git apply --check` before applying; conflicts print git's diagnostics and exit non-zero.
