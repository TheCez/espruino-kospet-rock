# Upgrading upstream Espruino

1. `bash tools/clone_references.sh` (fetches new upstream objects; does not move the pin).
2. `npm run upstream-check -- <tag-or-commit>` (add `--no-build` for patch-only check).
   Creates `firmware/build/upstream-check-<short>` and `out/upstream-check/<short>/REPORT.md` containing: commits ahead, upstream diffstat for patched files, patch result, size (text/data/bss) vs the production ELF, host test result.
3. Conflict: edit the patch against the new tree, update its `Upstream-Revision`, re-run.
4. Clean: bump the `espruino` row in `references/REVISIONS.tsv`, update every patch's `Upstream-Revision`, run `bash tools/build_firmware.sh`, `npm test`, `npm run host-gate`, `bash tools/upstream_graphics_harness.sh`, commit with new SHA256SUMS.
5. Never flash. Re-review S140/DFU compatibility for any new artifact.

Flash/RAM comparison uses `arm-none-eabi-size` (text+data = flash, data+bss = static RAM); Espruino heap sizing is a board variable, not in this number.
