#!/usr/bin/env bash
# Stage C16 Open onto an upstream Espruino worktree: board, runtime modules, patch series.
# Usage: stage_c16.sh <worktree>   (env C16_ALLOW_REV_MISMATCH=1 for upgrade testing)
set -euo pipefail
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
tree=${1:?usage: stage_c16.sh <espruino-worktree>}
pinned=$(awk -F'\t' '$1=="espruino"{print $3}' "$root/references/REVISIONS.tsv")
head=$(git -C "$tree" rev-parse HEAD)

# Return the worktree to pristine upstream (tracked + untracked; ignored toolchain/SDK caches survive).
git -C "$tree" checkout -q -- .
git -C "$tree" clean -fdq
if [[ -n "$(git -C "$tree" status --porcelain)" ]]; then echo "stage: worktree not clean after reset" >&2; exit 3; fi

cp "$root/firmware/board/C16.py" "$tree/boards/C16_OPEN.py"
cp "$root/firmware/board/C16_SAFE.py" "$tree/boards/C16_SAFE.py"
mkdir -p "$tree/libs/js/c16open"
cp "$root"/firmware/runtime/*.js "$tree/libs/js/c16open/"
cp "$root"/firmware/native/*.[ch] "$tree/libs/misc/"
# Build identity, generated into the disposable tree only (never committed).
dirty=$(git -C "$root" status --porcelain | head -c1)
commit=$(git -C "$root" rev-parse HEAD)${dirty:+-dirty}
# rock9: a number that only goes up, and only when what's on the watch changes, so that Rock Updater never offers the same thing twice.
[ "$(git -C "$root" rev-parse --is-shallow-repository)" = false ] || { echo "stage: the version number needs the full history: git fetch --unshallow" >&2; exit 1; }
build="rock$(git -C "$root" rev-list --count HEAD -- firmware/board firmware/native firmware/patches firmware/runtime references/REVISIONS.tsv)"
printf 'exports.build="%s";exports.commit="%s";exports.date="%s";exports.upstream="%s";\n' "$build" "$commit" "$(date -u +%Y-%m-%dT%H:%MZ)" "$head" > "$tree/libs/js/c16open/C16Build.js"

fail=0
while read -r p; do
  [[ -z "$p" || "$p" == \#* ]] && continue
  f="$root/firmware/patches/$p"
  rev=$(sed -n 's/^Upstream-Revision: //p' "$f" | head -1)
  if [[ "$rev" != "$head" && -z "${C16_ALLOW_REV_MISMATCH:-}" ]]; then
    echo "stage: $p expects upstream $rev but tree is $head" >&2; exit 4
  fi
  if ! git -C "$tree" apply --check "$f" 2>"$tree/.c16_patch_err"; then
    echo "stage: PATCH CONFLICT in $p (upstream $head):" >&2; cat "$tree/.c16_patch_err" >&2
    fail=1; rm -f "$tree/.c16_patch_err"; continue
  fi
  git -C "$tree" apply "$f"; echo "stage: applied $p"
done < "$root/firmware/patches/series"
rm -f "$tree/.c16_patch_err"
exit $fail
