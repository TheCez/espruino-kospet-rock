# Upstream Espruino audit

Pinned upstream: `espruino` @ `1bc4ba13848e45c010261e36b713dac5d20d0b9c` (2v29.655, committed 2026-12-18), from `references/REVISIONS.tsv`. The audit below was made at the earlier pin `2f0bc6bc2`.
Audit date 2026-11-13, repo HEAD `b7f1b3c` (clean at start).

## Inventory (measured)

| Item | Count / location |
|---|---|
| Native patches | 2 (`firmware/patches/0001-*.patch`, `0002-*.patch`; previously one `c16_lcd.patch`, split in this phase) |
| Upstream files patched | 4: `libs/graphics/lcd_spilcd_info.h`, `lcd_spilcd.c`, `lcd_spi_unbuf.c`, `libs/banglejs/jswrap_bangle.c` |
| Patch size | 0001: 3 files / 5 hunks / +24 −2; 0002: 1 file / 1 hunk / +12 −0 |
| Files added to upstream tree at build | `boards/C16_OPEN.py` (from `firmware/board/C16.py`), `libs/js/c16open/*.js` (4 modules from `firmware/runtime/`) |
| Upstream checkout `references/espruino` | clean (`git status` empty, HEAD == pinned) |

## Answers to the audit questions

1. **Modified upstream files**: the 4 above, plus additions listed above.
2. **C16-specific**: all of them. 0001: ST7789 init table + `C16_LCD_Y_OFFSET 24` window offset; `#if LCD_BPP==12||16` guard so the overlay code compiles on the 4-bit board; unbuf init renamed `lcdSendInitCmd_SPIUNBUF` to avoid a duplicate symbol. 0002: `#ifdef C16_OPEN` device block (shared I2C, HOME_BTN, timeouts, touch range).
3. **Tracked patches**: both, listed in `firmware/patches/series`, with headers (purpose, files, revision, deps, hardware, verification).
4. **Separate modules**: board definition (`firmware/board/C16.py`) and JS modules `C16Compat`, `C16Launcher`, `C16RGB565`, `C16GraphicsMode` (injected via `JSMODULESOURCES`, no upstream edits). Accelerometer/haptics/touch logic lives in JS, not C.
5. **Overwritten during build**: `boards/C16_OPEN.py` and `libs/js/c16open/` are recreated every build; the worktree is reset to pristine (`git checkout -- . && git clean -fd`) before staging, so nothing stale survives. (Previously the script used a fragile reverse-apply-if-applied step; removed.)
6. **Duplication**: none found of upstream C features. `lcd_spilcd.c` is reused; only the init table is new. The 4-bit buffered renderer and RGB444 output are upstream's own (`LCD_SPI` + `LCD_SPI_UNBUF`).
7. **Possible upstream extension points** (not yet used; candidates to drop patches):
   - `jswrap_bangle.c` device block: upstream picks devices by `#ifdef BANGLEJS3/…` in the file itself; no board-level hook found, so patch 0002 is needed. Candidate for an upstream PR.
   - LCD init table: upstream selects by `LCD_CONTROLLER_*` in `lcd_spilcd_info.h`; a new controller requires an edit there. Same PR candidate.
8. **Maintenance risks**:
   - 0001 hunk in `lcd_spilcd.c` is anchored on line numbers/context around `lcdFlip_SPILCD`, the area upstream edits most. Highest conflict risk.
   - 0002 inserts before `#ifdef BANGLEJS3` — breaks if upstream reorders device blocks.
   - `scripts/provision.sh` downloads toolchain/SDK from the network; `build_firmware.sh` depends on its output layout (`arm-gnu-toolchain-13.2.Rel1-…`).
   - Upstream's own `make` still merges an S140 **6.1.1** hex (`…_UNSAFE.hex`). That file must never be flashed on the observed 6.0.0 baseline. Our script produces the 6.0.0 merge separately and still labels it REVIEW_REQUIRED.
9. **Original checkout clean**: yes. `git worktree add` writes metadata under `references/espruino/.git/worktrees` only. Observed stale worktrees: `/tmp/c16-espruino-linux.*` and `out/upstream-graphics/espruino` (graphics harness, intended).
10. **Clean-checkout reproducibility**: see "Reproducibility evidence" below.

## Risk summary

Two small patches (+36/−2 lines total) is a healthy footprint. The only real risk is the `lcd_spilcd.c` hunk; `npm run upstream-check -- <rev>` reports conflicts and the diffstat of upstream changes to exactly these files.

## Reproducibility evidence (2026-11-13)

- `bash tools/build_firmware.sh` after the patch split: OK; `c16_open_application.{bin,elf,hex}` SHA256 identical to the pre-split Codex build (see `firmware/out/SHA256SUMS`).
- `npm run upstream-check -- 2f0bc6bc…` (fresh disposable worktree, toolchain cached via symlink, SDK re-downloaded by `provision.sh`): patches applied, build OK, size identical to production, and `.bin`/`.hex` SHA256 identical to `firmware/out` (the `.elf` hash differs; cause not investigated, plausibly embedded build paths): text 385280 / data 664 / bss 133004. `npm test` 25/25 pass; `npm run host-gate` pass.
- `references/espruino` remained clean (0 changed paths).
- Caveats: provisioning needs network (toolchain + SDK 15 downloads); the toolchain is shared by symlink from `firmware/build/espruino` when present. Flash fit: CODE 0x26000→0x84398 (385,132 bytes) per `check_elf_size`. No hardware verification; artifacts remain unflashable pending review.
