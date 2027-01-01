#!/usr/bin/env bash
# Everything that must pass before a build may be released: tests, build, start-up, storage and size checks, signature, update file.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"; cd "$root"; mkdir -p out
updater="${ROCK_UPDATER:-$root/../rock-updater}"
[ -x "$updater/switcher/build.sh" ] || { echo "Rock Updater missing: clone it next to this folder, as $updater"; exit 1; }
bash tools/clone_references.sh
npm run -s host-engine 2>&1 | tail -3
npm test > out/npm.log 2>&1 || { grep -A25 '^not ok\|✖' out/npm.log | head -60; echo CHECK_FAILED; exit 1; }
grep -E '^(#|ℹ) (pass|fail)' out/npm.log; npm run -s host-gate
bash tools/build_firmware.sh > out/firmware.log 2>&1 || { grep -aE 'error|Error|REFUSED|CONFLICT|stage:|overflow' out/firmware.log | head -40; tail -15 out/firmware.log; echo CHECK_FAILED; exit 1; }
grep -ahE '^(STORAGE_OK|BOOT_WDT_OK|DFU_OK|BUILD OK)' out/firmware.log
if [ -n "$(git status --porcelain)" ]; then echo "CHECK_OK (no update file: that needs a commit, for the version on the watch)"; exit 0; fi
t="$root/firmware/build/espruino"
export ROCK_ARM="$t/arm-gnu-toolchain-13.2.Rel1-x86_64-arm-none-eabi/bin/arm-none-eabi" ROCK_PY="${ROCK_PY:-python3}" ROCK_KEY="$t/targets/nrf5x_dfu/dfu_private_key.pem"
[ -n "${ROCK_NRFUTIL:-}" ] || ROCK_NRFUTIL="$(PATH="$PATH:$HOME/.nrfutil/bin:$t/scripts" command -v nrfutil)"; export ROCK_NRFUTIL
"$ROCK_PY" "$updater/switcher/make_espruino_bundle.py" firmware/out firmware/out/rock_espruino_update.zip
python3 - <<'PY'
import io, json, zipfile
z = zipfile.ZipFile("firmware/out/rock_espruino_update.zip")
app = lambda n: (lambda y: len(y.read(json.loads(y.read("manifest.json"))["manifest"]["application"]["bin_file"])))(zipfile.ZipFile(io.BytesIO(z.read(n))))
rows = [("Firmware, internal flash", app("firmware.zip"), 0xF5000 - 0x26000), ("Packed copy for quick switching", app("store.zip"), 0x8F000)]
print("| Part | Bytes | Limit | Free |\n| --- | ---: | ---: | ---: |")
for n, a, b in rows: print(f"| {n} | {a} | {b} | {b - a} |")
assert all(a <= b for _, a, b in rows), "too large"
PY
echo CHECK_OK
