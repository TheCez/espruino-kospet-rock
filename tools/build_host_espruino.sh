#!/usr/bin/env bash
# Build the pinned upstream Espruino Graphics engine for the host (out/host-espruino/espruino).
# Upstream source stays pristine: we only add a board file to a disposable worktree.
set -euo pipefail
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
src="$root/references/espruino"
tree="$root/out/host-espruino/tree"
pinned=$(awk -F'\t' '$1=="espruino"{print $3}' "$root/references/REVISIONS.tsv")
mkdir -p "$root/out/host-espruino"
git -C "$src" worktree prune
[[ -e "$tree/.git" ]] || git -C "$src" worktree add -q --detach "$tree" "$pinned"
[[ "$(git -C "$tree" rev-parse HEAD)" == "$pinned" ]] || git -C "$tree" checkout -qf --detach "$pinned"
git -C "$tree" checkout -q -- . && git -C "$tree" clean -fdq
cp "$root/tools/host-espruino/C16_BANGLE2_LINUX.py" "$tree/boards/"
# Host-only fixes for upstream bugs that trap on x86 but not on Cortex-M (see patch headers).
for p in "$root"/tools/host-espruino/*.patch; do
  git -C "$tree" apply --check "$p" || { echo "host patch conflict: $p" >&2; exit 4; }
  git -C "$tree" apply "$p"
done
make -C "$tree" clean >/dev/null 2>&1
make -C "$tree" BOARD=C16_BANGLE2_LINUX PYTHON=python3 -j"$(nproc)" > "$root/out/host-espruino/build.log" 2>&1 \
  || { tail -30 "$root/out/host-espruino/build.log" >&2; exit 1; }
cp "$tree"/bin/espruino_banglejs2 "$root/out/host-espruino/espruino"
echo "$pinned" > "$root/out/host-espruino/REVISION"
echo "HOST_ESPRUINO: built $root/out/host-espruino/espruino @ $pinned"
