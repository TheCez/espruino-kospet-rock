#!/usr/bin/env bash
# Moves the patch series to a newer Espruino with git. Each patch is one commit, named after its file, in firmware/build/rebase.
#   rebase_upstream.sh [commit]   default: newest upstream. Exit 0: moved. Exit 10: conflict, left in the working folder: fix the files,
#                                 `git add`, `git -c core.editor=true rebase --continue`, then:
#   rebase_upstream.sh --refresh  working folder -> firmware/patches and references/REVISIONS.tsv. To change a patch without a conflict:
#                                 edit there, `git add` the files, `git commit --fixup <commit of that patch>`, then --refresh.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"; src="$root/references/espruino"; tree="$root/firmware/build/rebase"; P="$root/firmware/patches"
pin="$(awk -F'\t' '$1=="espruino"{print $3}' "$root/references/REVISIONS.tsv")"
export GIT_AUTHOR_NAME="Rock port" GIT_AUTHOR_EMAIL=rock-port@localhost GIT_COMMITTER_NAME="Rock port" GIT_COMMITTER_EMAIL=rock-port@localhost
series() { grep -vE '^(#|$)' "$P/series"; }
if [ "${1:-}" != --refresh ]; then
  git -C "$src" fetch -q --tags origin master
  new="$(git -C "$src" rev-parse --verify "${1:-FETCH_HEAD}^{commit}")"
  git -C "$src" worktree prune
  [ -e "$tree/.git" ] || git -C "$src" worktree add -q --detach "$tree" "$pin"
  cd "$tree"; git rebase --abort 2>/dev/null || true; git reset -q --hard; git clean -fdq; git checkout -q --detach "$pin"
  for p in $(series); do git apply --index "$P/$p"; git commit -q --no-verify -m "$p"; done
  echo "$new" > "$(git rev-parse --git-path rock-target)"
  echo "REBASE ${pin:0:9} -> ${new:0:9}: $(git rev-list --count "$pin..$new") commits"
  if ! git rebase -q --empty=keep --onto "$new" "$pin"; then echo "CONFLICT in:"; git diff --name-only --diff-filter=U; exit 10; fi
fi
cd "$tree"; new="$(cat "$(git rev-parse --git-path rock-target)")"
[ ! -d "$(git rev-parse --git-path rebase-merge)" ] || { echo "a rebase is still open: git rebase --continue" >&2; exit 1; }
git diff --quiet HEAD || { echo "changes that belong to no patch yet: git commit --fixup <commit>" >&2; exit 1; }
GIT_SEQUENCE_EDITOR=true git rebase -q -i --autosquash --empty=keep "$new"
[ "$(git log --reverse --format=%s "$new..HEAD")" = "$(series)" ] || { echo "the commits don't match firmware/patches/series" >&2; exit 1; }
git grep -nE '^(<<<<<<<|>>>>>>>) ' HEAD -- '*.c' '*.h' '*.js' '*.ld' '*.py' && { echo "conflict markers left" >&2; exit 1; }
git log --reverse --format='%H %s' "$new..HEAD" | while read -r c p; do
  { sed '/^diff --git/,$d' "$P/$p" | sed "s/^Upstream-Revision: .*/Upstream-Revision: $new/"; git diff --abbrev=9 "$c^" "$c"; } > "$P/$p.new"; mv "$P/$p.new" "$P/$p"
done
# Espruino's own version, as its Makefile makes it: 2v29 and the commits since that release
v="$(git show "$new:src/jsutils.h" | sed -n 's/.*define JS_VERSION .*"\([0-9]*v[0-9]*\)".*/\1/p' | head -1)"
c="$(git rev-list --count "RELEASE_${v/v/V}..$new")"; [ "$c" = 0 ] || v="$v.$c"
awk -F'\t' -v OFS='\t' -v r="$new" -v v="$v" '$1=="espruino"{$3=r; $5=v} 1' "$root/references/REVISIONS.tsv" > "$tree/../revisions"; cat "$tree/../revisions" > "$root/references/REVISIONS.tsv"
echo "PATCHES_OK on ${new:0:9}"
