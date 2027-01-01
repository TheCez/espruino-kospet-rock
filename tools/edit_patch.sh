#!/bin/bash
# Edit one patch of firmware/patches/series safely: reset the disposable worktree to the pinned upstream, apply every
# earlier patch, commit, apply the target, run an edit script (python3 <script>, cwd = worktree), regenerate the
# target's diff under its existing header, print the change, reset the worktree. Aborts on the first error, so a
# half-staged worktree can never be diffed into a patch (that happened twice by hand on 2026-11-15).
# Usage: bash tools/edit_patch.sh 0005 edit.py
set -euo pipefail
N="$1"; EDIT="$(realpath "$2")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; W="$ROOT/firmware/build/espruino"; P="$ROOT/firmware/patches"
PIN="$(awk '$1=="espruino"{print $3}' "$ROOT/references/REVISIONS.tsv" 2>/dev/null || true)"
[ -n "$PIN" ] || PIN="$(grep -m1 '^Upstream-Revision:' "$P"/0001-*.patch | awk '{print $2}')"
T="$(ls "$P"/"$N"-*.patch)"; TMP="$(mktemp)"
cd "$W"; git reset -q --hard "$PIN"; git clean -fdq
while read -r f; do [[ "$f" =~ ^#|^$ ]] && continue; [ "$P/$f" = "$T" ] && break; git apply "$P/$f"; done < "$P/series"
git add -A; git commit -qm "tmp: before $N" --allow-empty; git apply "$T"
python3 "$EDIT"
git add -N .; (sed -n '1,/^diff --git/p' "$T" | sed '$d'; git diff) > "$TMP"
diff <(grep -v '^index' "$T") <(grep -v '^index' "$TMP") || true
cp "$TMP" "$T"; rm -f "$TMP"; git reset -q --hard "$PIN"; git clean -fdq
