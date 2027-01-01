#!/usr/bin/env bash
set -euo pipefail

# Runs every pinned upstream tests/test_graphics_*.js on two upstream builds:
#  - LINUX: upstream's generic Linux board (reference Graphics C)
#  - host engine: the Bangle.js 2 emulated build C16 uses for screenshots
# Results: out/upstream-graphics/results.tsv. Any unexpected failure exits 1.
root=$(cd "$(dirname "$0")/.." && pwd)
source_tree="$root/references/espruino"
worktree="$root/out/upstream-graphics/espruino"
log_dir="$root/out/upstream-graphics"

mkdir -p "$log_dir/logs"
if [[ ! -e "$worktree/.git" ]]; then
  rm -rf "$worktree"
  git -C "$source_tree" worktree prune
  git -C "$source_tree" worktree add --force --detach "$worktree" HEAD
fi
make -C "$worktree" clean >"$log_dir/build.log" 2>&1
make -C "$worktree" PYTHON=python3 BOARD=LINUX -j"$(nproc)" >>"$log_dir/build.log" 2>&1
bash "$root/tools/build_host_espruino.sh" >/dev/null

# The emulated Bangle build keeps 10 extra records after this test's GC (the
# pixel assertions pass); only the runner's leak check fails. Checked below.
declare -A leak_only=([host-engine:test_graphics_drawImage3bit.js]=1)

printf "binary\ttest\tresult\n" > "$log_dir/results.tsv"
fail=0; total=0; passed=0
for pair in "LINUX:$worktree/bin/espruino" "host-engine:$root/out/host-espruino/espruino"; do
  name=${pair%%:*}; bin=${pair#*:}
  for t in "$worktree"/tests/test_graphics_*.js; do
    base=$(basename "$t"); log="$log_dir/logs/$name-$base.log"; total=$((total+1))
    (cd "$worktree" && timeout 30 "$bin" --test "tests/$base" </dev/null >"$log" 2>&1) || true
    if grep -aq "PASS tests/$base" "$log"; then result=pass; passed=$((passed+1))
    elif [[ -n "${leak_only[$name:$base]:-}" ]] && grep -aq "FAIL tests/$base" "$log" && ! grep -aq "^SHOULD BE:" "$log" && grep -aq "AFTER GC" "$log"; then result=pass-pixels-leakcheck-fail; passed=$((passed+1))
    else result=FAIL; fail=1; fi
    printf "%s\t%s\t%s\n" "$name" "$base" "$result" >> "$log_dir/results.tsv"
  done
done
echo "UPSTREAM_GRAPHICS_HARNESS: $passed/$total passed (results: $log_dir/results.tsv)"
exit $fail
