#!/bin/bash
# Date derivation for the daily publish, split out of daily-build.sh so it can be
# tested against real git repos (test/publish-dates.test.ts sources this file).
#
# WHY THIS EXISTS. daily-build.sh announces the dates it published. It used to
# derive them from the STAGED changes of the current run only. When a push fails,
# v0.32 correctly clears the announce list — nothing reached DigitalOcean, so
# nothing is announceable — but the commit stays on local main, ahead of origin.
# The NEXT run stages its own changes, derives only its own dates, and pushes:
# the stranded date deploys inside that push and is never announced at all.
#
# The fix is to treat "ahead of the remote" as part of what this run is about to
# publish, because that is literally what the push sends.

# Dates whose digest artifact differs in HEAD from <base-ref> — the NET effect a
# push would have on the deployed tree.
#
#   $1 repo dir   $2 base ref (e.g. origin/main, FETCH_HEAD)
#
# NET, not "paths touched across the ahead commits". If one unpushed commit adds
# a date and a later one reverts or deletes it, the deployed tree will not have
# it, and announcing it would link a page that does not exist. --diff-filter=AM
# keeps added/modified and drops deletions, so unpublishing a day stays silent.
#
# Empty when the base ref is unknown (offline, fresh clone). Under-announcing is
# the safe direction; announcing something undeployed is the cardinal sin here.
unpushed_digest_dates() {
  local repo="$1" base="$2" three two
  git -C "$repo" rev-parse --verify -q "$base" >/dev/null 2>&1 || return 0
  # Three dots (merge base to HEAD): only THIS checkout's commits. Two dots also
  # listed dates the remote changed and this checkout lacked, so a checkout
  # BEHIND origin (the corpus rerun pushes to main) "pushed its backlog" and the
  # rejected push failed the run (2026-12-16, 12-20).
  three="$(git -C "$repo" diff --no-renames --name-only --diff-filter=AM "$base"...HEAD -- data/digests 2>/dev/null \
    | sed -nE 's|.*/([0-9]{4}-[0-9]{2}-[0-9]{2})\.json$|\1|p' | sort -u)"
  # --no-renames: two digests with similar content otherwise pair up as a
  # rename (R), which --diff-filter=AM drops.
  # ...and the date must still differ from the remote (two dots): a stranded
  # commit that reached origin some other way (a hand cherry-pick) is already
  # deployed and announced, and must not be announced again.
  two="$(git -C "$repo" diff --no-renames --name-only --diff-filter=AM "$base" HEAD -- data/digests 2>/dev/null \
    | sed -nE 's|.*/([0-9]{4}-[0-9]{2}-[0-9]{2})\.json$|\1|p' | sort -u)"
  [ -n "$three" ] && [ -n "$two" ] || return 0
  comm -12 <(printf '%s\n' "$three") <(printf '%s\n' "$two")
}

# Dates from the currently STAGED digest changes — this run's own output.
staged_digest_dates() {
  local repo="$1"
  git -C "$repo" diff --cached --name-only -- data/digests 2>/dev/null \
    | sed -nE 's|.*/([0-9]{4}-[0-9]{2}-[0-9]{2})\.json$|\1|p' \
    | sort -u
}

# Merge two newline-separated date lists: dedupe, drop blanks. Either may be
# empty, which is the common case (no backlog).
union_dates() {
  printf '%s\n%s\n' "$1" "$2" | sed '/^$/d' | sort -u
}

# Resolve the ref to compare against, refreshing it first. Prefers the freshly
# fetched FETCH_HEAD, falls back to the remote-tracking ref, and prints nothing
# when neither exists so callers degrade instead of comparing against garbage.
resolve_remote_base() {
  local repo="$1"
  # FETCH_HEAD is only trustworthy when THIS fetch succeeded. The file persists
  # from earlier runs, so preferring it unconditionally would compare against a
  # stale remote while offline and invent a backlog — which double-announces a
  # date that is already deployed and already announced.
  if git -C "$repo" fetch origin main >/dev/null 2>&1 \
    && git -C "$repo" rev-parse --verify -q FETCH_HEAD >/dev/null 2>&1; then
    echo FETCH_HEAD
  elif git -C "$repo" rev-parse --verify -q origin/main >/dev/null 2>&1; then
    echo origin/main
  fi
}

# Fast-forward the branch checked out in <repo> to origin/main. Three tries,
# FF_RETRY_SLEEP (default 20) seconds apart; no retry once main has diverged,
# because a retry cannot change that. On failure it prints git's own last error
# lines, so the log names the cause: on 2026-12-16 and 12-20 this step failed
# at 01:00 with its output discarded and passed when run by hand.
ff_from_origin() {
  local repo="$1" err="" i
  for i in 1 2 3; do
    if err="$( { git -C "$repo" fetch origin main && git -C "$repo" merge --ff-only FETCH_HEAD; } 2>&1 >/dev/null )"; then
      return 0
    fi
    if git -C "$repo" rev-parse --verify -q FETCH_HEAD >/dev/null 2>&1 \
      && ! git -C "$repo" merge-base --is-ancestor HEAD FETCH_HEAD 2>/dev/null \
      && ! git -C "$repo" merge-base --is-ancestor FETCH_HEAD HEAD 2>/dev/null; then
      break
    fi
    [ "$i" -lt 3 ] && sleep "${FF_RETRY_SLEEP:-20}"
  done
  printf '%s\n' "$err" | grep -v '^hint:' | sed '/^$/d' | tail -n 4 | sed 's/^/    git: /'
  return 1
}

# Push main from <repo>. When origin/main moved on since this run started (the
# corpus rerun pushes to main from its own worktree), merge it and push once
# more: a merge, never a rebase (a rebase flattened 193 commits on 2026-12-13),
# and a conflict aborts the merge and fails. Any other refusal (a pre-push hook,
# auth) fails without a merge. Prints git's output either way.
push_main_with_catchup() {
  local repo="$1" out gd st paths blog
  if out="$(git -C "$repo" push origin main 2>&1)"; then
    printf '%s\n' "$out"
    return 0
  fi
  printf '%s\n' "$out"
  printf '%s\n' "$out" | grep -qE 'non-fast-forward|\(fetch first\)' || return 1
  # Never merge over a git operation someone left half done: its abort would
  # throw their work away.
  gd="$(git -C "$repo" rev-parse --absolute-git-dir 2>/dev/null)" || return 1
  for st in MERGE_HEAD CHERRY_PICK_HEAD REVERT_HEAD REBASE_HEAD rebase-merge rebase-apply; do
    if [ -e "$gd/$st" ]; then
      echo "    a git operation is in progress ($st); origin/main not merged, nothing pushed"
      return 1
    fi
  done
  echo "  → origin/main moved on; merging it and pushing again"
  if ! out="$(git -C "$repo" fetch origin main 2>&1)"; then
    echo "    fetch of origin/main failed; nothing pushed"
    printf '%s\n' "$out" | grep -v '^hint:' | sed '/^$/d' | tail -n 3 | sed 's/^/    git: /'
    return 1
  fi
  if ! out="$(git -C "$repo" merge --no-edit --no-ff -m "Merge origin/main into the 1am run" FETCH_HEAD 2>&1)"; then
    paths="$(git -C "$repo" diff --name-only --diff-filter=U 2>/dev/null | head -n 5 | tr '\n' ' ')"
    # Abort only the merge this call started (no operation was in progress above).
    [ -e "$gd/MERGE_HEAD" ] && git -C "$repo" merge --abort >/dev/null 2>&1
    echo "    merge of origin/main failed; merge undone, nothing pushed${paths:+ (conflicts: ${paths% })}"
    printf '%s\n' "$out" | grep -v '^hint:' | sed '/^$/d' | tail -n 3 | sed 's/^/    git: /'
    return 1
  fi
  # A push carries only what has been built (the run's own build passed before
  # this point). When origin brought code, build the merged tree first; if that
  # fails, undo the merge and push nothing.
  if [ -n "$(git -C "$repo" diff --name-only HEAD^1 HEAD -- . ':(exclude)data' 2>/dev/null)" ]; then
    echo "    origin/main brought code; building the merged tree before the push"
    blog="$(mktemp "${TMPDIR:-/tmp}/oncbrain-catchup-build.XXXXXX")"
    if ! (cd "$repo" && bash -c "${CATCHUP_BUILD_CMD:-npm run build --silent}") >"$blog" 2>&1; then
      tail -n 5 "$blog" | sed 's/^/    build: /'
      rm -f "$blog"
      git -C "$repo" reset -q --merge ORIG_HEAD
      echo "    build of the merged tree failed; merge undone, nothing pushed"
      return 1
    fi
    rm -f "$blog"
  fi
  git -C "$repo" push origin main 2>&1
}
