#!/bin/bash
# Formatting the way CI checks it (gofmt for Go, Biome for the client), so that no session's pull request fails on it.
#
#   format.sh edit    after an edit (Claude Code's Edit or Write, Codex's apply_patch): formats the files it changed
#                     (the hook's JSON on stdin names them)
#   format.sh commit  before a command with a git commit in it: refuses a message that skips CI; formats the files
#                     the commit takes (staged, named in the command, or every changed one with -a), and if any
#                     changed, stops the commit to add them; stops it too while Biome finds anything to warn of in
#                     them (CI fails on a warning: package.json's check)
#
# Sessions write files with tools and scripts, never through an editor that formats on save: this is that editor.
# Only the commit's own files, in the checkout it runs in (a worktree's, not the shared one): several sessions share
# the machine, and one's untracked file is never another's to format or to be stopped by (the audit, 2026-11-24).
#
# Every agent runs it the same: Claude Code from .claude/settings.json, Codex from .codex/hooks.json.
set -u
input=$(cat)

# fmt formats the files given (paths from the checkout's top) that CI formats; prints those it changed.
fmt() {
	local f before
	for f in "$@"; do
		[ -f "$f" ] || continue
		case "$f" in
		*.go) [[ "$f" == internal/assets/dist/* ]] && continue ;;
		web/*.ts | web/*.css | web/*.json | e2e/*.ts | e2e/*.json | *.json) ;;
		*) continue ;;
		esac
		before=$(shasum "$f")
		case "$f" in
		*.go) gofmt -w "$f" ;;
		*) [ -n "$biome" ] && "$biome" check --write --files-ignore-unknown=true --no-errors-on-unmatched "$f" >/dev/null 2>&1 ;;
		esac
		[ "$before" != "$(shasum "$f")" ] && echo "$f"
	done
}

# top goes to the top of the checkout we're in, and finds Biome there or in the main checkout (a worktree has no
# node_modules of its own).
top() {
	cd "$(git rev-parse --show-toplevel 2>/dev/null)" 2>/dev/null || exit 0
	local main
	main=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
	biome=$(ls "$PWD"/node_modules/@biomejs/cli-*/biome "$main"/node_modules/@biomejs/cli-*/biome 2>/dev/null | head -1)
}

case "${1:-}" in
edit)
	# Claude Code names the file (tool_input.file_path); Codex's apply_patch gives the patch, whose "*** Add File:",
	# "*** Update File:" and "*** Move to:" lines name the files, relative to the session's folder (cwd).
	files=$(jq -r '
		(.tool_input.file_path // .tool_response.filePath // empty),
		([.tool_input | .. | strings] | join("\n") | split("\n")[]
			| capture("^\\*\\*\\* (Add File|Update File|Move to): (?<p>.+)$")? | .p)' <<<"$input" 2>/dev/null)
	dir=$(jq -r '.cwd // empty' <<<"$input")
	while IFS= read -r f; do
		[ -n "$f" ] || continue
		[[ "$f" == /* ]] || f="${dir:-$PWD}/$f"
		(cd "$(dirname "$f")" 2>/dev/null && top && fmt "${f#"$PWD"/}" >/dev/null)
	done <<<"$files"
	exit 0
	;;
commit)
	# The command is a string (Claude Code's Bash) or, in Codex, may come as argv: ["bash", "-lc", "git commit …"].
	cmd=$(jq -r '(.tool_input.command // .tool_input.cmd // empty) | if type == "array" then join(" ") else . end' <<<"$input")
	# Only a command that commits: the hook's filter lets others through.
	grep -qE '(^|[;&|(]|\s)git(\s+-C\s+\S+)?\s+commit\b' <<<"$cmd" || exit 0
	# A skip marker in a commit's message skips every check of the push, the one that would refuse it too.
	if grep -qiE '\[(skip ci|ci skip|no ci|skip actions|actions skip)\]' <<<"$cmd"; then
		echo "The commit's message holds [skip ci] or the like: GitHub would run no check and no deploy on it. Reword it." >&2
		exit 2
	fi
	# The checkout the command commits in: where the session's shell is, or the command's own `cd` if it starts so.
	dir=$(jq -r '.cwd // empty' <<<"$input")
	cd "${dir:-${CLAUDE_PROJECT_DIR:-.}}" 2>/dev/null || exit 0
	if [[ "$cmd" =~ ^cd[[:space:]]+([^[:space:]\;\&]+) ]]; then
		to=${BASH_REMATCH[1]//\"/}
		cd "${to/#\~/$HOME}" 2>/dev/null || exit 0
	fi
	# The git command itself, up to its message (a message's words are no options: „go test -race“ isn't -a), and
	# its -C, the checkout it commits in.
	commit=$(grep -oE 'git(\s+-C\s+\S+)?\s+commit\b.*' <<<"$cmd" | head -1)
	commit=$(sed -E 's/[[:space:]](-m|-F|--message|--file|-C[[:space:]]|-c[[:space:]]|<<).*//' <<<"${commit#*commit}")
	if [[ "$cmd" =~ git[[:space:]]+-C[[:space:]]+([^[:space:]\;\&]+)[[:space:]]+commit ]]; then
		to=${BASH_REMATCH[1]//\"/}
		cd "${to/#\~/$HOME}" 2>/dev/null || exit 0
	fi
	top
	# What the commit takes: what's staged, the files the command names (`git add a b && git commit`), and with -a
	# every tracked file changed.
	files=$( (
		git diff --cached --name-only
		for w in $cmd; do
			w=${w//\"/}
			[ -f "$w" ] && echo "${w#./}"
		done
		grep -qE '(^|\s)(-[a-zA-Z]*a[a-zA-Z]*|--all)(\s|$)' <<<"$commit" && git diff --name-only
	) | sort -u)
	[ -n "$files" ] || exit 0
	# shellcheck disable=SC2086 # the repo's paths have no spaces
	changed=$(fmt $files)
	if [ -n "$changed" ]; then
		# the whole command was stopped before it ran: a `git add` in it never staged anything either
		echo "Formatted as CI wants it, so the command was stopped before any of it ran (a git add in it too): run it whole again, these files formatted now:" >&2
		echo "$changed" >&2
		exit 2
	fi
	client=$(grep -E '^(web|e2e)/.*\.(ts|css|json)$|^[^/]*\.json$' <<<"$files" | while read -r f; do [ -f "$f" ] && echo "$f"; done)
	# shellcheck disable=SC2086
	if [ -n "$biome" ] && [ -n "$client" ] && ! out=$("$biome" ci --error-on-warnings --colors=off $client 2>&1); then
		echo "Biome found something to fix, so the commit was stopped (CI would fail on it too):" >&2
		echo "$out" | grep -vE '^\s*$' | head -60 >&2
		exit 2
	fi
	exit 0
	;;
esac
