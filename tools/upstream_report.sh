#!/usr/bin/env bash
# What changed upstream between two revisions, as far as it concerns this port. Usage: upstream_report.sh <old> <new>
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"; cd "$root/references/espruino"; o=$1 n=$2
files="$(grep -h '^diff --git' "$root"/firmware/patches/*.patch | sed 's|.* b/||' | sort -u)"
echo "Espruino ${o:0:9} → ${n:0:9}: $(git rev-list --count "$o..$n") commits."
echo; echo "Files that we patch and upstream changed:"; echo '```'; echo "$files" | xargs git diff --stat=120 "$o" "$n" --; echo '```'
echo "Start-up, Bluetooth, tools, and the board we follow:"; echo '```'
git diff --stat=120 "$o" "$n" -- targets/nrf5x targetlibs/nrf5x_15/nrf5x_linkers boards/BANGLEJS2.py boards/NRF52840DK.py scripts/provision.sh make/family/NRF52.make; echo '```'
