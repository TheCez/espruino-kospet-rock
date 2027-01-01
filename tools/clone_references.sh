#!/usr/bin/env bash
# Gets other projects' sources at the revisions of references/REVISIONS.tsv. Without names: what the build and the tests need.
# Usage: clone_references.sh [name...]
set -euo pipefail
refs="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/references"
[ $# -gt 0 ] || set -- espruino bangleapps jeffmer docs
for name in "$@"; do
  IFS=$'\t' read -r _ url rev _ < <(awk -F'\t' -v n="$name" '$1==n' "$refs/REVISIONS.tsv")
  [ -n "${rev:-}" ] || { echo "no $name in REVISIONS.tsv" >&2; exit 2; }
  path="$refs/$name"
  [ -d "$path/.git" ] || git clone -q --filter=blob:none --no-checkout "$url" "$path"
  git -C "$path" cat-file -e "$rev^{commit}" 2>/dev/null || git -C "$path" fetch -q --tags origin
  git -C "$path" checkout -q --detach "$rev"
  echo "$name ${rev:0:9}"
done
