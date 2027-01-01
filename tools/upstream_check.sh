#!/usr/bin/env bash
# Test C16 Open against another upstream Espruino rev/tag WITHOUT touching the pinned baseline.
# Usage: npm run upstream-check -- <commit|tag> [--no-build]   Report: out/upstream-check/<short>/REPORT.md
set -uo pipefail
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
src="$root/references/espruino"
target=${1:?usage: upstream_check.sh <commit|tag> [--no-build]}
git -C "$src" fetch -q --tags origin 2>/dev/null || echo "(fetch failed; using local objects)"
rev=$(git -C "$src" rev-parse --verify "$target^{commit}") || { echo "unknown rev $target" >&2; exit 2; }
pinned=$(awk -F'\t' '$1=="espruino"{print $3}' "$root/references/REVISIONS.tsv")
short=${rev:0:9}
tree="$root/firmware/build/upstream-check-$short"; out="$root/out/upstream-check/$short"
mkdir -p "$out"; rep="$out/REPORT.md"
git -C "$src" worktree prune
[[ -e "$tree/.git" ]] || git -C "$src" worktree add -q --detach "$tree" "$rev"
files=$(cd "$root/firmware/patches" && sed -n 's/^Upstream-Files: //p' *.patch | tr ' ' '\n' | sort -u)
{
echo "# Upstream check: $target ($rev)"; echo; echo "Pinned baseline: $pinned"; echo "Commits ahead of pinned: $(git -C "$src" rev-list --count "$pinned..$rev")"; echo
echo "## Upstream changes to files our patches touch"; echo '```'
git -C "$src" diff --stat "$pinned" "$rev" -- $files boards/NRF52840DK.py scripts/provision.sh; echo '```'
} > "$rep"
export C16_ALLOW_REV_MISMATCH=1
if ! bash "$root/tools/stage_c16.sh" "$tree" > "$out/stage.log" 2>&1; then
  { echo "## RESULT: PATCH CONFLICT"; echo '```'; cat "$out/stage.log"; echo '```'; } >> "$rep"; cat "$rep"; exit 1
fi
{ echo "## Patch application: OK"; echo '```'; cat "$out/stage.log"; echo '```'; } >> "$rep"
status=0
if [[ "${2:-}" != "--no-build" ]]; then
  if BUILD_TREE="$tree" OUT="$out" UPSTREAM_REV="$rev" bash "$root/tools/build_firmware.sh" > "$out/build.stdout" 2>&1; then
    base=$(cat "$root/firmware/out/c16_open_size.txt" 2>/dev/null || "$root/firmware/build/espruino/arm-gnu-toolchain-13.2.Rel1-x86_64-arm-none-eabi/bin/arm-none-eabi-size" "$root/firmware/out/c16_open_application.elf")
    { echo "## Build: OK"; echo; echo "Baseline size (text/data/bss):"; echo '```'; echo "$base"; echo '```'; echo "Candidate:"; echo '```'; cat "$out/c16_open_size.txt"; echo '```'; } >> "$rep"
  else
    status=1; { echo "## Build: FAILED (see $out/build.stdout)"; echo '```'; grep -E "error|Error" "$out/build.stdout" | head -20; echo '```'; } >> "$rep"
  fi
fi
( cd "$root" && npm test --silent > "$out/npm_test.log" 2>&1 ) && echo "## Host tests: pass" >> "$rep" || { echo "## Host tests: FAIL" >> "$rep"; status=1; }
cat "$rep"; exit $status
