#!/usr/bin/env bash
# The version of this firmware, as 2v29.655-001: Espruino's own version (references/REVISIONS.tsv), and our maintenance number.
# That one starts at 001 with each new Espruino, and only goes up when what's on the watch changes. Rock Updater shows 2v29.655, and only
# from 002 on ours too: 2v29.655.002.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
[ "$(git rev-parse --is-shallow-repository)" = false ] || { echo "the version number needs the full history: git fetch --unshallow" >&2; exit 1; }
base="$(awk -F'\t' '$1=="espruino"{print $5}' references/REVISIONS.tsv)"
[[ "$base" =~ ^[0-9]+v[0-9.]+$ ]] || { echo "no Espruino version in REVISIONS.tsv" >&2; exit 1; }
since="$(git log -1 --format=%H -G$'^espruino\t' -- references/REVISIONS.tsv)"
printf '%s-%03d\n' "$base" $(($(git rev-list --count "${since:-HEAD}..HEAD" -- firmware/board firmware/native firmware/patches firmware/runtime) + 1))
