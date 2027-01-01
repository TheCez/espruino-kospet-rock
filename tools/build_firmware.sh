#!/usr/bin/env bash
# Reproducible C16 Open build. Env: C16_BOARD (C16_OPEN default | C16_SAFE), BUILD_TREE (default firmware/build/espruino), OUT (default firmware/out),
# UPSTREAM_REV (default pinned revision from references/REVISIONS.tsv), C16_ALLOW_REV_MISMATCH.
set -euo pipefail
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
source_tree="$root/references/espruino"
build_tree=${BUILD_TREE:-$root/firmware/build/espruino}
board=${C16_BOARD:-C16_OPEN}
tag=$(echo "$board" | tr A-Z a-z)
case "$board" in C16_OPEN) def_out=$root/firmware/out ;; C16_SAFE) def_out=$root/firmware/out-safe ;; *) echo "unknown board $board" >&2; exit 2 ;; esac
out=${OUT:-$def_out}
pinned=$(awk -F'\t' '$1=="espruino"{print $3}' "$root/references/REVISIONS.tsv")
rev=${UPSTREAM_REV:-$pinned}
test -d "$source_tree/.git" || { echo "Run tools/clone_references.sh first." >&2; exit 2; }
rev=$(git -C "$source_tree" rev-parse --verify "$rev^{commit}") || { echo "unknown upstream rev $rev" >&2; exit 2; }
[[ "$rev" == "$pinned" ]] || echo "NOTE: building non-pinned upstream $rev (pinned: $pinned)" >&2
mkdir -p "$(dirname "$build_tree")" "$out" "$root/firmware/build/bin"
ln -sf "$(command -v python3)" "$root/firmware/build/bin/python"
git -C "$source_tree" worktree prune
if [[ ! -e "$build_tree/.git" ]]; then git -C "$source_tree" worktree add --detach "$build_tree" "$rev"; fi
[[ "$(git -C "$build_tree" rev-parse HEAD)" == "$rev" ]] || git -C "$build_tree" checkout -q --detach "$rev"
# Reuse the downloaded toolchain between worktrees; the SDK is re-provisioned per tree (partial symlinks break the build).
cache="$root/firmware/build/espruino"
if [[ "$build_tree" != "$cache" && -d "$cache/arm-gnu-toolchain-13.2.Rel1-x86_64-arm-none-eabi" ]]; then
  ln -sfn "$cache/arm-gnu-toolchain-13.2.Rel1-x86_64-arm-none-eabi" "$build_tree/arm-gnu-toolchain-13.2.Rel1-x86_64-arm-none-eabi"
fi
bash "$root/tools/stage_c16.sh" "$build_tree"
(
  cd "$build_tree"
  set +u # Upstream provision.sh tests optional variables without defaults.
  export PATH="$root/firmware/build/bin:$build_tree/scripts:$PATH"
  pip() { return 0; }
  source scripts/provision.sh "$board"
  arm-none-eabi-gcc --version | head -1 | tee "$out/toolchain.txt"
  make clean
  # DFU_UPDATE_BUILD: app-only signed zip; no merged SoftDevice hex (never the S140 6.1.1 one).
  BOARD="$board" RELEASE=1 DFU_UPDATE_BUILD=1 make 2>&1 | tee "$out/build.log"
)
toolchain="$build_tree/arm-gnu-toolchain-13.2.Rel1-x86_64-arm-none-eabi/bin"
"$toolchain/arm-none-eabi-objcopy" -O binary "$build_tree"/bin/*${tag}.elf "$out/${tag}_application.bin"
cp "$build_tree"/bin/*${tag}.elf "$out/${tag}_application.elf"
cp "$build_tree"/bin/*${tag}.app_hex "$out/${tag}_application.hex"
"$toolchain/arm-none-eabi-objdump" -h "$build_tree"/bin/*${tag}.elf > "$out/${tag}_sections.txt"
"$toolchain/arm-none-eabi-readelf" -l "$build_tree"/bin/*${tag}.elf > "$out/${tag}_program_headers.txt"
"$toolchain/arm-none-eabi-size" "$build_tree"/bin/*${tag}.elf | tee "$out/${tag}_size.txt"
{ echo "upstream=$rev"; (cd "$root/firmware/patches" && sha256sum series *.patch); } > "$out/patches.txt"
cp "$build_tree"/bin/*${tag}.zip "$out/${tag}_dfu.zip"
rm -f "$out"/${tag}_merged_*.hex # superseded: install via DFU zip (app only)
# Hard safety gates learned from release a728b78 (watch hung at LFCLK start).
if grep -q -- "-DESPR_LSE_ENABLE\|-DCONFIG_NFCT_PINS_AS_GPIOS" "$out/build.log"; then echo "REFUSED: LSE crystal or UICR-writing NFCT flag in build" >&2; exit 5; fi
# PebbleOS keeps its assets and data behind the first 2 MiB of the external flash (patch 0016).
size=$(grep -h "define FLASH_SAVED_CODE_LENGTH" "$build_tree/gen/platform_config.h" | grep -o "[0-9x]*$" || true)
[[ $((size)) -eq $((0x200000)) ]] && grep -q "Flash after Storage is reserved" "$out/${tag}_application.bin" \
  || { echo "REFUSED: Storage could reach PebbleOS's flash (length ${size:-unknown})" >&2; exit 7; }
echo "STORAGE_OK 2 MiB, the rest is reserved"
# Boot-safety gate on the binary (patch 0003): in main (jshInit is inlined), the watchdog CRV=5s
# (0x28000=163840) must be written before the first LFCLKSRC (CLOCK+0x518=#1304) store, else an early
# hang cannot reset (the Rock's bootloader never starts the watchdog itself).
main_addr=$("$toolchain/arm-none-eabi-nm" "$out/${tag}_application.elf" | awk '$3=="main"{print $1}')
"$toolchain/arm-none-eabi-objdump" -d --start-address=0x$main_addr --stop-address=$(printf '0x%x' $((0x$main_addr+0x400))) "$out/${tag}_application.elf" \
  | awk '/#163840/&&!w{w=NR} /str.*#1304/&&!c{c=NR} /\.word\s+0x4001e000/{n=NR}
         END{if(!w||!c||w>c){print "REFUSED: watchdog not started before LFCLK in main (wdt="w" lfclk="c")";exit 1}
             if(n){print "REFUSED: main references NVMC (UICR write path, e.g. REGOUT0)";exit 1}
             print "BOOT_WDT_OK watchdog started before LFCLK; no NVMC/UICR access in main"}' >&2 || exit 6
python3 -I "$root/tools/verify_dfu.py" "$out/${tag}_dfu.zip" "$out/${tag}_application.elf" "$build_tree" | tee "$out/dfu_verify.txt"
dirty=$(git -C "$root" status --porcelain | head -c1)
commit=$(git -C "$root" rev-parse HEAD)${dirty:+-dirty}
{ echo "c16_commit=$commit"; echo "c16_build=$(grep -o 'rock[0-9]*' "$build_tree/libs/js/c16open/C16Build.js" | head -1)"; echo "upstream=$rev"; echo "toolchain=$(cat "$out/toolchain.txt")"; echo "built=$(date -u +%Y-%m-%dT%H:%MZ)";
  tail -1 "$out/${tag}_size.txt" | awk '{print "text="$1" data="$2" bss="$3}'; cat "$out/dfu_verify.txt"; echo "map=not produced by the upstream Espruino nRF52 build";
  echo "dfu_zip_sha256=$(sha256sum "$out/${tag}_dfu.zip" | cut -d' ' -f1)"; } > "$out/RELEASE.txt"
(cd "$out" && sha256sum ${tag}_* patches.txt dfu_verify.txt RELEASE.txt > SHA256SUMS)
echo "BUILD OK upstream=$rev out=$out"
