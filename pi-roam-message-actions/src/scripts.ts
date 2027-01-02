// The files' snapshots, as POSIX shell scripts run where the session works (also on a machine reached by SSH).
//
// A snapshot is a commit of the worktree's files (what Git ignores left out), its message the branch and its commit then,
// its parents a commit of the staged state and one of what Git ignored, as ignore patterns. It is made through a private copy of the index, so the person's index,
// branches and stash are never touched, and kept under refs Git never pushes and drops with the worktree:
//
//   refs/worktree/pi-roam-message-actions/s/<session>/<entry>   the files before that message
//   refs/worktree/pi-roam-message-actions/end/<session>         when the session's last run ended
//   refs/worktree/pi-roam-message-actions/backup/<time>         the files before a revert
//
// Only separate worktrees, as T3 Code and Pi Web UI hold it: a project's main folder is where people work themselves.
// Values come in as environment variables, never as part of a script. The last line says how it went.

const PRELUDE = String.raw`
set -eu
export LC_ALL=C GIT_OPTIONAL_LOCKS=0 GIT_LITERAL_PATHSPECS=1
export GIT_AUTHOR_NAME=pi GIT_AUTHOR_EMAIL=pi@localhost GIT_COMMITTER_NAME=pi GIT_COMMITTER_EMAIL=pi@localhost
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR GIT_OBJECT_DIRECTORY GIT_NAMESPACE GIT_PREFIX 2>/dev/null || :
no() { echo "no $1"; exit 0; }
refs=refs/worktree/pi-roam-message-actions
root=$(git rev-parse --path-format=absolute --show-toplevel 2>/dev/null) || no not-git
cd "$root"
gitdir=$(git rev-parse --absolute-git-dir)
[ "$gitdir" != "$(git rev-parse --path-format=absolute --git-common-dir)" ] || no main-folder
`;

const CHECKED = String.raw`
head=$(git rev-parse -q --verify HEAD) || no no-commit
branch=$(git symbolic-ref -q HEAD || echo detached)
for busy in MERGE_HEAD CHERRY_PICK_HEAD REVERT_HEAD BISECT_LOG rebase-merge rebase-apply index.lock; do
	[ ! -e "$gitdir/$busy" ] || no in-progress
done
[ "$(git config --bool core.sparseCheckout || :)" != true ] || no unsupported
[ -z "$(git ls-files -v | grep '^[a-zS]' | head -n 1)" ] || no unsupported
tmp=$(mktemp -d "$gitdir/pi-roam-message-actions.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
trap 'exit 1' HUP INT TERM
# Sets $files and $staged. The copies keep the index's time, by which Git finds changes made in the same moment.
snapshot() {
	cp -p "$gitdir/index" "$tmp/index"
	cp -p "$gitdir/index" "$tmp/staged"
	staged=$(GIT_INDEX_FILE="$tmp/staged" git write-tree)
	GIT_INDEX_FILE="$tmp/index" git -c advice.addEmbeddedRepo=false add -A .
	[ -z "$(GIT_INDEX_FILE="$tmp/index" git ls-files -s | grep '^160000' | head -n 1)" ] || no unsupported
	files=$(GIT_INDEX_FILE="$tmp/index" git write-tree)
}
keep() {
	git -c core.quotePath=false ls-files -o -i --exclude-standard --directory |
		sed -e 's/[][\\*?! ]/\\&/g' -e 's,^,/,' >"$tmp/ignored"
	ignored=$(printf '100644 blob %s\tignored\n' "$(git hash-object -w "$tmp/ignored")" | git mktree)
	printf '%s\n%s\n' "$head" "$branch" | git commit-tree "$files" \
		-p "$(echo staged | git commit-tree "$staged")" -p "$(echo ignored | git commit-tree "$ignored")"
}
`;

/** Saves the files as they are before the messages `$ENTRIES` (each once), and drops what is old. */
export const SAVE = `${PRELUDE}${String.raw`
missing=
for entry in $ENTRIES; do
	git rev-parse -q --verify "$refs/s/$SESSION/$entry" >/dev/null || missing="$missing $entry"
done
[ -n "$missing" ] || { echo ok; exit 0; }
`}${CHECKED}${String.raw`
snapshot
commit=$(keep)
for entry in $missing; do git update-ref "$refs/s/$SESSION/$entry" "$commit"; done
drop() { while read -r _ ref; do git update-ref -d "$ref"; done; }
git for-each-ref --sort=-committerdate --format='%(committerdate:unix) %(refname)' "$refs/s/$SESSION" | tail -n +101 | drop
old=$(($(date +%s) - 60 * 86400))
git for-each-ref --format='%(committerdate:unix) %(refname)' "$refs" | awk -v old="$old" '$1 < old' | drop
echo ok
`}`;

/** Notes that a run of the session ended, for the other sessions that work in this worktree. */
export const ENDED = `${PRELUDE}${String.raw`
[ -n "$(git for-each-ref --count=1 "$refs/s/$SESSION")" ] || { echo ok; exit 0; }
git update-ref "$refs/end/$SESSION" "$(echo ended | git commit-tree "$(git hash-object -t tree -w /dev/null)")"
echo ok
`}`;

const FOUND = String.raw`
saved=$(git rev-parse -q --verify "$refs/s/$SESSION/$ENTRY") || no no-snapshot
[ "$(git show -s --format=%B "$saved" | head -n 2)" = "$(printf '%s\n%s' "$head" "$branch")" ] || no head-moved
# Another session's run that started or ended since, or that started within a day and never said it ended.
others=$(git for-each-ref --format='%(committerdate:unix) %(refname)' "$refs/s" "$refs/end" |
	awk -v me="$SESSION" -v since="$(git show -s --format=%ct "$saved")" -v now="$(date +%s)" '
		{ split($2, part, "/"); who = part[5]; if (who == me) next; seen[who] = 1 }
		part[4] == "s" && $1 > start[who] { start[who] = $1 }
		part[4] == "end" { end[who] = $1 }
		END {
			for (who in seen)
				if (start[who] >= since || end[who] >= since || (start[who] > end[who] && now - start[who] < 86400)) { print "shared"; exit }
		}')
[ -z "$others" ] || no shared
snapshot
# A saved file (or one now standing where a saved file's folder was) that Git ignores by now is not in this snapshot, and
# Git would overwrite it unasked: known to the snapshot, it is kept with it first.
git diff-tree -r --no-renames --name-only --diff-filter=A -z "$files" "$saved^{tree}" | xargs -0 sh -c '
	for path; do
		while [ "$path" != . ]; do
			if [ -L "$path" ] || { [ -e "$path" ] && { [ "$path" = "$1" ] || [ ! -d "$path" ]; }; }; then printf "%s\\0" "$path"; fi
			path=$(dirname "$path")
		done
		shift
	done' sh >"$tmp/hidden"
if [ -s "$tmp/hidden" ]; then
	GIT_INDEX_FILE="$tmp/index" git add -f --pathspec-from-file="$tmp/hidden" --pathspec-file-nul
fi
# What Git ignored back then was never saved, so it stays as it is, also where Git doesn't ignore it any more.
git cat-file blob "$saved^2:ignored" >"$tmp/ignored"
GIT_INDEX_FILE="$tmp/index" git ls-files -c -i --exclude-from="$tmp/ignored" -z >"$tmp/kept"
if [ -s "$tmp/kept" ]; then
	GIT_INDEX_FILE="$tmp/index" git update-index -z --force-remove --stdin <"$tmp/kept"
fi
files=$(GIT_INDEX_FILE="$tmp/index" git write-tree)
# By path, once each: a file can change, its staging, or both.
count=$({
	git diff-tree -r --no-renames --name-only "$files" "$saved^{tree}"
	git diff-tree -r --no-renames --name-only "$staged" "$saved^1^{tree}"
} | sort -u | wc -l)
`;

/** Answers `ready <how many files change> <the files' state now>`, changing nothing. */
export const CHECK = `${PRELUDE}${CHECKED}${FOUND}${String.raw`
echo "ready $((count)) $files:$staged"
`}`;

/**
 * Puts the files and the staged state back to before the message `$ENTRY`, if they still are in `$STATE`; the files as
 * they were are kept first. Git checks every file before it changes one and refuses to replace a file it doesn't know.
 * Answers `done <backup>`.
 */
export const REVERT = `${PRELUDE}${CHECKED}${FOUND}${String.raw`
[ "$files:$staged" = "$STATE" ] || no changed
backup=$(keep)
git update-ref "$refs/backup/$(date +%s)-$$" "$backup"
GIT_INDEX_FILE="$tmp/index" git -c core.hooksPath=/dev/null read-tree -m -u "$files" "$saved^{tree}" || no changed
if ! git read-tree --reset "$saved^1^{tree}"; then
	GIT_INDEX_FILE="$tmp/index" git -c core.hooksPath=/dev/null read-tree -m -u "$saved^{tree}" "$files"
	no in-progress
fi
git update-index -q --refresh >/dev/null 2>&1 || :
echo "done $backup"
`}`;

/** Puts the files back to `$BACKUP` after a revert to before `$ENTRY` whose conversation didn't move. */
export const UNDO = `${PRELUDE}${CHECKED}${String.raw`
snapshot
saved=$(git rev-parse -q --verify "$refs/s/$SESSION/$ENTRY")
[ "$files" = "$(git rev-parse "$saved^{tree}")" ] || no changed
GIT_INDEX_FILE="$tmp/index" git -c core.hooksPath=/dev/null read-tree -m -u "$files" "$BACKUP^{tree}"
git read-tree --reset "$BACKUP^1^{tree}"
git update-index -q --refresh >/dev/null 2>&1 || :
echo ok
`}`;
