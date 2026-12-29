#!/bin/sh
# Makes a release of the game the live one, and goes back to the one before if the new one isn't healthy. As root, or
# from CI through deploy-ci.sh:
#
#   almanac-deploy v2.0.0        by hand (also how to go back to an older one)
#   almanac-deploy v2.0.0 ci     as CI asks: not a release that failed before (below), nor one older than the live one
#                                (an earlier run's failed jobs, run again, ask for the version planned then)
#
# It runs as a unit of its own (almanac-deploy-v2.0.0: journalctl -u), and whoever started it follows its output: a
# deploy goes to its end, going back included, even if the session that started it is cut (CI cancelled, the network
# gone; Ctrl-C stops only the following: `systemctl stop almanac-deploy-v2.0.0` stops the deploy). One deploy at a
# time: a second waits for the first. Nor beside a bank reload (almanac-bank, bank.sh, takes the same lock): each
# waits for the other, so the bank a new program reads before the restart (below) is the one it then plays, and the
# program a reload checks its bank with is the one that plays it. The lock doesn't cover a reload's own work in the
# game (today's questions voided, the days ahead drawn again): the server does that within its next minute
# (play.KeepDays), after bank.sh has let the lock go, a write at a time, so it holds the game's one writer only briefly
# (#700; on 23 Nov 2026 a redraw held it for the whole drawing, a write probe timed out, and the watch below sent a
# healthy release back). A version that is live already is left as it is, so CI asks for the latest release after
# every merge, and a deploy that didn't happen is tried again.
#
# A release that went back for not being healthy is marked (/var/lib/almanac-deploy/unhealthy-vX.Y.Z, its first line
# says why), and CI doesn't ask for it again: every merge would cut play twice for a release that fails the same way.
# One that never came up after it began to migrate the database (its start made the copy, below) is marked by its
# migrations too, those it brought that the version before didn't have, each by its SHA-256 (`almanac migrations`): CI
# refuses any release that brings one of them unchanged, so the next patch, which carries it, isn't tried either; a
# changed migration is. By hand, either is deployed all the same. A mark goes once its version is live and healthy,
# or every migration it names is.
#
# The release comes from GitHub, and is taken only with its signature (almanac-linux-arm64.sig, made by the deploy
# workflow with a key that only it holds; /etc/almanac/release-signers is its public half, from deploy/release-signers)
# and only if the program says it is that version, asked as the game's user: the program is checked before anything of
# it runs. A release without one (from before signatures) is never taken: only one kept here already (the five used
# latest are kept in /usr/local/lib/almanac, each checked when it came) can be gone back to.
#
# The bank: the new program reads the bank the game plays (the checkout almanac-bank keeps, bank.sh) before anything
# restarts, as the game's user, and a program that refuses it isn't deployed: the game stays as it is, with no cut in
# play. That is the floor under going back: the bank is written for the program that was live when it came (a field
# older programs don't know: `theme`, 23 Nov 2026; a waiver of a rule they don't have), so an older program, which
# would refuse it and start on an older copy of the bank or not at all, is never put back by hand; and a newer one
# with a check the bank doesn't pass yet waits for the bank's fix. Going back by itself is to the program that was
# live, which read this bank: a reload and a deploy never run at once (the lock above).
#
# Nothing the game plays lives only in its memory (every game is in the database, step by step), so a restart cuts no
# play, and the deploy restarts at once. Connections that come during the restart wait in systemd's socket
# (almanac.socket) for the new server.
#
# The database: a version that brings a migration the database hasn't had copies it as it first starts, before
# migrating (before-vX.Y.Z.db: store.KeepCopy); this script can't, as the socket starts the server again as soon as a
# connection comes. So the disk must have room for that copy and the migrations, twice the database, or the deploy
# stops before the restart. Going back puts the copy in the database's place, by renaming it, if the failed version
# made it: a program refuses a database that has a migration it doesn't know (internal/store), so the version before
# can only start on the database as it was before the new one migrated it. The failed version's database, its log
# with it, is kept beside it (failed-vX.Y.Z-<time>.db, pruned with the other copies after a month), for what it wrote
# and why it failed. A version without a migration makes no copy, and going back from it leaves the database as it is.
# Whatever stops this midway while the game is stopped, the game is started again as it ends.
#
# Healthy: the server answers as the new version within three minutes, and then keeps answering, the same process,
# for two more (a crash after a good start goes back too). Keeps answering: it's asked every 15 seconds, and three
# misses in a row send it back. /api/health holds a failed write probe's answer for 30 s (probeEvery,
# internal/server/api.go), so polls 15 s apart read one slow write at most twice: only a failure that lasts sends a
# release back, not one stalled write read three times (as polls 5 s apart did, 23 Nov 2026). A hang that begins in
# the watch's last half minute passes it; the monitors that poll the game (README: Наблюдение) see it then.
set -eu
usage="usage: almanac-deploy vX.Y.Z [ci]"
tag=${1:-}
# A version: v and three numbers, the whole string (no second line, no path).
case $tag in *[!v0-9.]* | '') tag=bad ;; esac
if ! printf '%s\n' "$tag" | grep -Exq 'v(0|[1-9][0-9]{0,5})(\.(0|[1-9][0-9]{0,5})){2}' || [ $# -gt 2 ]; then
	echo "$usage" >&2
	exit 1
fi
mode=${2:-}
case $mode in "" | ci) ;; *)
	echo "$usage" >&2
	exit 1
	;;
esac

# Its own unit, followed from here: what it prints comes back, and it goes on if this is cut off.
if [ -z "${ALMANAC_DEPLOY_UNIT:-}" ]; then
	unit=almanac-deploy-$tag
	journalctl -f -q -o cat --since "$(date '+%Y-%m-%d %H:%M:%S')" "_SYSTEMD_UNIT=$unit.service" &
	follower=$!
	ran=0
	systemd-run --unit="$unit" --collect --wait --quiet --service-type=exec --setenv=ALMANAC_DEPLOY_UNIT=1 \
		"$(readlink -f "$0")" "$@" || ran=$?
	sleep 1 # its last lines reach the journal
	kill "$follower" 2>/dev/null || true
	exit "$ran"
fi

# Where everything is (deploy/setup.sh puts it there; the tests, deploy/deploy_test.go, elsewhere).
dir=/usr/local/lib/almanac
data=/var/lib/almanac
link=/usr/local/bin/almanac
marks=/var/lib/almanac-deploy
signers=/etc/almanac/release-signers
lock=/run/almanac-deploy.lock # bank.sh's too
bank=/srv/almanac-bank        # the bank's checkout (bank.sh's repo; the game's BANK_DIR)

trap '' PIPE # its output is the journal's; nothing that reads it going away may stop it
exec 9>"$lock"
if ! flock -n 9; then
	echo "another deploy, or a bank reload (almanac-bank), is under way: $tag waits for it"
	flock 9
fi

db=$data/almanac.db
program=$dir/almanac-$tag
unhealthy=$marks/unhealthy-$tag

# The running server, from the machine itself.
api() { curl -fsSk --max-time 5 --resolve almanac.bg:443:127.0.0.1 -X "$1" "https://almanac.bg/api/$2"; }
# A broken transfer can still have delivered the version. Require curl itself to have succeeded.
answers() {
	body=$(api GET health 2>/dev/null) || return 1
	case $body in *"\"version\":\"$1\""*) return 0 ;; *) return 1 ;; esac
}
# A program's migrations. Never take a partial list from a program that failed.
migrations() { timeout 30 setpriv --reuid=almanac --regid=almanac --clear-groups "$1" migrations 2>/dev/null; }

previous=$(readlink "$link" || true)
if [ "$previous" = "$program" ] && answers "$tag"; then
	echo "live already: $tag"
	exit 0
fi
live=${previous##*/almanac-}
if [ "$mode" = ci ] && printf '%s.%s\n' "${tag#v}" "${live#v}" |
	awk -F. '{ exit !(NF == 6 && ($1 < $4 || $1 == $4 && ($2 < $5 || $2 == $5 && $3 < $6))) }'; then
	echo "not taken from CI: $tag is older than $live, which is live; going back is by hand (almanac-deploy $tag)" >&2
	exit 1
fi
if [ -f "$unhealthy" ]; then
	cat "$unhealthy" >&2
	if [ "$mode" = ci ]; then
		echo "not tried again from CI: a new release goes out, or almanac-deploy $tag by hand" >&2
		exit 1
	fi
	echo "deployed all the same, by hand"
fi

incoming=
work=
stopped=
# shellcheck disable=SC2329 # called by the EXIT trap
finish() {
	# The game stopped for going back, and this cut off midway: started again, whatever it starts on.
	if [ -n "$stopped" ]; then systemctl start almanac.socket almanac || true; fi
	if [ -n "$incoming" ]; then rm -rf "$incoming"; fi
	if [ -n "$work" ]; then rm -rf "$work"; fi
}
trap finish EXIT
trap 'exit 1' HUP INT TERM
work=$(mktemp -d)

# The program, checked before anything of it runs.
if [ -e "$program" ]; then
	echo "$tag is here already"
	touch "$program" # the latest used, kept
else
	if ! grep -q '^[^#[:space:]]' "$signers" 2>/dev/null; then
		echo "not taken: $signers names no key, and a release is taken only with its signature (deploy/release-signers)" >&2
		exit 1
	fi
	incoming=$(mktemp -d "$dir/.incoming.XXXXXX")
	chmod 755 "$incoming" # the game's user runs it, below
	url=https://github.com/almanac-bg/almanac/releases/download/$tag/almanac-linux-arm64
	# A stalled download holds the bank reload's lock too, even after the job that asked for it is gone.
	download() { curl -fsSL --proto '=https' --connect-timeout 10 --max-time 180 --retry 2 -o "$1" "$2"; }
	download "$incoming/almanac" "$url"
	if ! download "$incoming/almanac.sig" "$url.sig"; then
		echo "not taken: $tag has no signature (one from before signatures can't be deployed, unless it's kept in $dir)" >&2
		exit 1
	fi
	ssh-keygen -Y verify -f "$signers" -I almanac-release -n almanac-release -s "$incoming/almanac.sig" <"$incoming/almanac"
	chmod 755 "$incoming/almanac"
	said=$(setpriv --reuid=almanac --regid=almanac --clear-groups "$incoming/almanac" version)
	if [ "$said" != "$tag" ]; then
		echo "not taken: the program says it is $said, not $tag" >&2
		exit 1
	fi
	mv "$incoming/almanac" "$program"
fi

# Its migrations, and CI's check of them against those that failed before.
if ! migrations "$program" >"$work/brings"; then
	: >"$work/brings" # an old release by hand may predate the command
fi
if [ "$mode" = ci ]; then
	if [ ! -s "$work/brings" ]; then
		echo "not taken from CI: $tag couldn't list its migrations, so they can't be checked against those that failed" >&2
		exit 1
	fi
	for mark in "$marks"/unhealthy-v*; do
		[ -f "$mark" ] || continue
		sed -n 's/^migration //p' "$mark" >"$work/failed"
		if [ -s "$work/failed" ] && grep -qxFf "$work/failed" "$work/brings"; then
			head -n 1 "$mark" >&2
			echo "not tried from CI: $tag brings that release's migration, unchanged:" >&2
			grep -xFf "$work/failed" "$work/brings" >&2
			echo "change it, or almanac-deploy $tag by hand" >&2
			exit 1
		fi
	done
fi

# The bank the game plays, read by this program before the restart (above). `almanac bank check` says „the server
# would not play this bank“ of one it can't load (cmd/almanac/bank.go; deploy_test.go holds the two together); what
# else it fails on (a category's size, a national day, the bank's rules: bank lint's, which the server never runs) is
# the bank's keeper's, not a reason to hold a release. An old release by hand may predate the check.
if [ -f "$bank/categories.json" ]; then
	status=0
	reads=$(timeout 300 setpriv --reuid=almanac --regid=almanac --clear-groups "$program" bank check "$bank" 2>&1) || status=$?
	case $reads in *"the server would not play this bank"*)
		printf '%s\n' "$reads" | grep -v ': warning: ' | head -n 20 >&2
		echo "not deployed: $tag doesn't read the bank the game plays ($bank), so nothing restarted: an older program than the bank goes no further back (deploy one that reads it), a newer one waits for the bank's fix (almanac-bank)" >&2
		exit 1
		;;
	esac
	# The bank's own rules return 1 with a tally (bank.Count.String). An error without one, a crash or a
	# timeout tells CI nothing about whether the server can read the bank.
	if [ "$status" -gt 1 ] || { [ "$status" -eq 1 ] && [ "$mode" = ci ] &&
		! printf '%s\n' "$reads" | grep -E ' [0-9]+ errors, [0-9]+ warnings' >/dev/null; }; then
		echo "not deployed: $tag bank check didn't finish (exit $status), so nothing restarted" >&2
		exit 1
	fi
fi

# Room for a copy of the database and its migrations: refused here, before the restart.
size=0
for file in "$db" "$db-wal"; do
	[ -e "$file" ] || continue
	bytes=$(stat -c %s "$file")
	size=$((size + bytes))
done
if ! space=$(df --output=avail -B1 "$data") ||
	! room=$(printf '%s\n' "$space" | awk 'END { if (NF != 1 || $1 !~ /^[0-9]+$/) exit 1; print $1 }'); then
	echo "not deployed: couldn't measure free space in $data" >&2
	exit 1
fi
if [ "$room" -lt $((2 * size)) ]; then
	echo "not deployed: $((room >> 20)) MB free in $data, and a copy of the database with its migrations may take $((2 * size >> 20)) MB" >&2
	exit 1
fi

restarted=$(date +%s)
ln -sfn "$program" "$link"
healthy=
answered=
if systemctl restart almanac; then
	why="it didn't answer as $tag within three minutes"
	until=$((restarted + 180))
	while [ "$(date +%s)" -lt "$until" ]; do
		sleep 1
		if answers "$tag"; then
			healthy=1 answered=1
			break
		fi
	done
else
	why="systemctl restart failed"
fi
if [ -n "$healthy" ]; then
	echo "answering: $tag; watching it for two minutes"
	pid=$(systemctl show -p MainPID --value almanac)
	missed=0
	until=$(($(date +%s) + 120))
	while [ "$(date +%s)" -lt "$until" ]; do
		sleep 15 # not less than half of the health probe's probeEvery (above)
		if [ "$(systemctl show -p MainPID --value almanac)" != "$pid" ]; then
			healthy='' why="it stopped after it started"
			break
		fi
		if answers "$tag"; then missed=0; else missed=$((missed + 1)); fi
		if [ "$missed" -ge 3 ]; then
			healthy='' why="it stopped answering"
			break
		fi
	done
fi
if [ -n "$healthy" ]; then
	echo "live: $tag"
	rm -f "$unhealthy"
	# A mark whose migrations have all run now, healthy, holds nothing back any more.
	sed 's/^[0-9a-f]*  //' "$work/brings" >"$work/names"
	for mark in "$marks"/unhealthy-v*; do
		[ -f "$mark" ] && [ -s "$work/names" ] || continue
		sed -n 's/^migration [0-9a-f]*  //p' "$mark" >"$work/named"
		if [ -s "$work/named" ] && ! grep -vxFf "$work/names" "$work/named" >/dev/null; then
			echo "their migrations have run: $(head -n 1 "$mark")"
			rm -f "$mark"
		fi
	done
	# The five used latest are kept, to go back to any of them: almanac-deploy <tag>.
	# shellcheck disable=SC2012 # the names are versions: no spaces, no new lines
	ls -t "$dir"/almanac-v* | tail -n +6 | while read -r old; do
		if [ "$old" != "$program" ]; then rm -f "$old"; fi
	done
	exit 0
fi

echo "$tag isn't healthy: $why (journalctl -u almanac)" >&2
copy=$data/before-$tag.db
migrated=
if [ -e "$copy" ] && [ "$(stat -c %Y "$copy")" -ge "$restarted" ]; then migrated=1; fi
mkdir -p "$marks"
{
	echo "$tag went back at $(date -u '+%Y-%m-%d %H:%M UTC'): $why"
	# It never came up, and had begun to migrate: its migrations are the likely cause, and the next patch brings them.
	if [ -n "$migrated" ] && [ -z "$answered" ] && [ -n "$previous" ]; then
		if migrations "$previous" >"$work/had" && [ -s "$work/had" ]; then
			grep -vxFf "$work/had" "$work/brings" | sed 's/^/migration /' || true
		else
			echo "(the version before can't list its migrations: this one alone is marked)"
		fi
	fi
} >"$unhealthy"
if [ -z "$previous" ] || [ "$previous" = "$program" ]; then
	echo "nothing to go back to" >&2
	exit 1
fi
# The socket too, while the database is put back: a connection to it would start the server midway.
stopped=1
if ! systemctl stop almanac.socket almanac; then
	echo "cannot stop both the socket and the service: leaving the program and database together; recovery needs attention" >&2
	exit 1
fi
ln -sfn "$previous" "$link"
restored=" (on the database as it is: $tag didn't migrate it)"
if [ -n "$migrated" ]; then
	# The failed version's database is kept, its log with it; then the log goes, for the copy to take the database's
	# place by a rename: the database there at every moment is a whole one (never a log replayed onto another's file).
	failed=$data/failed-$tag-$(date -u '+%Y%m%dT%H%M%SZ').db
	ln -f "$db" "$failed"
	if [ -e "$db-wal" ]; then ln -f "$db-wal" "$failed-wal"; fi
	rm -f "$db-wal" "$db-shm"
	mv -f "$copy" "$db"
	sync
	restored=", on the database as it was before $tag ($tag's kept: $(basename "$failed"))"
fi
systemctl start almanac.socket almanac
stopped=
back=$(basename "$previous")
for _ in $(seq 60); do
	sleep 1
	if answers "${back#almanac-}"; then
		echo "back to $back$restored" >&2
		exit 1
	fi
done
echo "back to $back$restored, but it doesn't answer either (journalctl -u almanac)" >&2
exit 1
