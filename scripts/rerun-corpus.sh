#!/usr/bin/env bash
# v0.66: re-run the analysis on every published date in the current card format.
#
# Run it from a DEDICATED worktree on a branch of main, never the 1am cron's
# checkout (adversarial review 1.10: the cron commits whatever it finds).
#   git worktree add -b rerun/v066 ~/oncbrain-rerun origin/main
#   (symlink node_modules, .env and oncbrain.db into it), then
#   scripts/rerun-corpus.sh
#
# What it does, one date at a time, OLDEST first (prior-estimate stamps read
# earlier dates, so those must be rebuilt first):
#   - pauses 00:40-02:30 so the nightly cron gets the claude-cli session;
#   - build:day with lineage off (no card carries a lineage stamp today, and the
#     pass would DM the curator for every returning trial) and a 30-day cache,
#     so a gate fix found later replays from the cached answers;
#   - a session-limit failure waits 30 minutes and retries the SAME date; any
#     other failure gets one retry, then is recorded in failed.txt and skipped
#     (a rebuild of a published date with a dropped study fails BEFORE the
#     write, so a failure never unpublishes anything);
#   - checks the artifact (parses, no quote/span/anchor key, the card count did
#     not fall) and commits ONLY that date's digest and Obsidian note;
#   - merges origin/main before each date (live overrides and card counts);
#   - every RERUN_PUSH_EVERY dates: npm test, astro check, astro build, push.
#
# Env: RERUN_DATES="d1 d2" (default: every data/digests date), RERUN_PUSH_EVERY
# (default 3), RERUN_NO_PUSH=1 (commit locally only), RERUN_MAX_DATES=N (stop
# after N dates this run: the first-10 checkpoint), RERUN_LOG_DIR,
# RERUN_PER_DAY=N (start at most N dates a day; a day starts at 02:30, after the
# 1am cron, so the cap's work runs overnight and leaves the daytime usage
# window free; the count survives a restart), RERUN_EVERY_DAYS=N (start a date
# only when N run days have passed since the last date started: N=2 builds one
# date every other day; it also survives a restart), RERUN_ACCEPT_COUNT="date:live->n ..."
# (the curator approved that date's change from the live count to n: e.g. a new talk card).
#
# First run: RERUN_NO_PUSH=1 RERUN_MAX_DATES=10 scripts/rerun-corpus.sh, grade
# those 10 dates, then run again without either variable (done.txt resumes).
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
LOG_DIR="${RERUN_LOG_DIR:-$ROOT/data/.cache/rerun}"
mkdir -p "$LOG_DIR"
DONE="$LOG_DIR/done.txt"
FAILED="$LOG_DIR/failed.txt"
PROGRESS="$LOG_DIR/progress.txt"
touch "$DONE" "$FAILED" "$PROGRESS"
PUSH_EVERY="${RERUN_PUSH_EVERY:-3}"
PER_DAY_LOG="$LOG_DIR/per-day.txt"
touch "$PER_DAY_LOG"
if [ -n "${RERUN_PER_DAY:-}" ] && ! [[ "$RERUN_PER_DAY" =~ ^[1-9][0-9]*$ ]]; then
  echo "RERUN_PER_DAY must be a positive integer" >&2
  exit 2
fi
if [ -n "${RERUN_EVERY_DAYS:-}" ] && ! [[ "$RERUN_EVERY_DAYS" =~ ^[1-9][0-9]*$ ]]; then
  echo "RERUN_EVERY_DAYS must be a positive integer" >&2
  exit 2
fi
DATES="${RERUN_DATES:-$(ls data/digests/*.json | sed 's#.*/##; s#\.json$##' | sort)}"

export TRIAL_LINEAGE=off
export BUILD_CACHE_TTL_HOURS="${BUILD_CACHE_TTL_HOURS:-720}"

say() { echo "$(date '+%Y-%m-%d %H:%M') $*" | tee -a "$PROGRESS"; }

# A claude CLI sign-in failure: it fails every date the same way, so the run
# stops instead of skipping each date as failed. The CLI's own text (2.1.340)
# is "This computer's sign-in has ended. Sign in again to go on." (Opus r21).
SIGNIN_FAILED="sign-in has ended|sign in again to go on|please run /login|not logged in|invalid api key|oauth token (has )?expired|authentication_error"

# Remove the last line of a file (the per-day line of a date that never ran),
# the same on BSD and GNU (Codex r22: `sed -i ''` fails on GNU after editing).
drop_last_line() {
  local tmp
  tmp="$(mktemp)" && sed '$d' "$1" > "$tmp" && cat "$tmp" > "$1"
  rm -f "$tmp"
}

# Bring origin/main into this branch before each date and before a push, so a
# build reads the live overrides (a curator edit or a Telegram "drop" made on
# main) and the live card count. Merge, never rebase: this branch carries merge
# commits (fix branches, main), and `git pull --rebase` flattens them from the
# fork point and replays every commit, which conflicted on a cherry-picked one
# (2026-12-13, 193 commits). bash reads this script as it runs, so a merge that
# would rewrite it stops the run instead.
sync_main() {
  if ! git fetch -q origin main; then
    say "sync: fetch failed; building on the last fetched main"
    return 1
  fi
  git merge-base --is-ancestor FETCH_HEAD HEAD && return 0
  if ! git merge -q --no-ff --no-commit FETCH_HEAD; then
    say "sync: merge of origin/main failed; aborting the merge and stopping"
    git merge --abort 2>/dev/null
    exit 2
  fi
  # Checked on the merged result, so a runner fix main got by cherry-pick (the
  # same text) passes (Opus r21).
  if ! git diff --cached --quiet HEAD -- scripts/rerun-corpus.sh; then
    git merge --abort 2>/dev/null
    say "sync: main changed scripts/rerun-corpus.sh; merge it with the runner stopped; stopping"
    exit 2
  fi
  if ! git commit -q --no-edit; then
    git merge --abort 2>/dev/null
    say "sync: the merge commit failed; stopping"
    exit 2
  fi
  return 0
}

push_main() {
  [ "${RERUN_NO_PUSH:-}" = "1" ] && return 0
  # Not during the 1am cron: the push step now runs the test suite and two
  # astro builds, which share node_modules caches with the cron (Opus r21).
  wait_for_cron
  if ! sync_main; then
    say "push: the commits stay local and are pushed on the next attempt or restart"
    return 1
  fi
  # A push to main deploys every code commit on this branch: run what CLAUDE.md
  # requires before any push (Opus r20), then the site build.
  if ! npm test > "$LOG_DIR/push-test.log" 2>&1; then
    say "push: npm test failed (see push-test.log); not pushing"
    return 1
  fi
  if ! npx astro check > "$LOG_DIR/push-check.log" 2>&1; then
    say "push: astro check failed (see push-check.log); not pushing"
    return 1
  fi
  if ! npm run build --silent > "$LOG_DIR/site-build.log" 2>&1; then
    say "push: astro build failed (see site-build.log); not pushing"
    return 1
  fi
  if git push -q origin HEAD:main; then
    say "pushed $(git log --oneline -1 | cut -c1-60)"
    return 0
  fi
  say "push failed; the commits stay local and are pushed on the next attempt or restart"
  return 1
}

# Read with fs, by absolute path: require("data/...") resolves as a package name.
cards_in() { node -e 'const j=JSON.parse(require("fs").readFileSync(require("path").resolve(process.argv[1]),"utf8"));let n=0;for(const s of j.digest.sites)n+=s.studies.length;console.log(n)' "$1" 2>/dev/null || echo 0; }

# Preflight: every filed PDF must be reachable (this checkout, or the checkout
# the symlinked DB lives in), or the PDF identity check cannot run and a
# mismatched PDF (paper 19) would feed another trial's text (Codex v0.66 r4).
# Fails CLOSED: a missing or unreadable DB, or an empty papers table, stops
# the run (Opus r4). Read-only, so sqlite3 never creates an empty DB.
DB="${DB_PATH:-oncbrain.db}"
[ -f "$DB" ] || { say "preflight: no database at $DB; stopping"; exit 2; }
DBREAL="$(realpath "$DB")" || { say "preflight: cannot resolve $DB; stopping"; exit 2; }
DBROOT="$(dirname "$DBREAL")"
# immutable=1: a read-only open in the Dropbox folder failed with "unable to
# open database file" while the file was fine (2026-12-11); the preflight only
# counts rows and lists paths, so a snapshot read is enough.
DBURI="file:$DBREAL?mode=ro&immutable=1"
total="$(sqlite3 "$DBURI" "select count(*) from papers")" || { say "preflight: cannot read papers from $DB; stopping"; exit 2; }
[ "${total:-0}" -gt 0 ] || { say "preflight: papers table is empty in $DB; stopping"; exit 2; }
pdfs="$(sqlite3 "$DBURI" "select pdf_path from papers where pdf_path is not null and pdf_path <> ''")" || { say "preflight: cannot list filed PDFs; stopping"; exit 2; }
missing=0
while IFS= read -r p; do
  [ -n "$p" ] || continue
  [ -f "$ROOT/$p" ] || [ -f "$DBROOT/$p" ] || missing=$((missing + 1))
done <<< "$pdfs"
if [ "$missing" -gt 0 ]; then
  say "preflight: $missing filed PDF(s) not found under $ROOT or $DBROOT; stopping"
  exit 2
fi
say "preflight: $total papers, every filed PDF found"
# The identity check itself must run: it abstains with no pdftotext on PATH,
# with PDF_IDENTITY_CHECK=off, or on unreadable files (Opus r5).
canary="$(DB_PATH="$DB" npx tsx build/pdf-identity-canary.ts 2>&1)" || { say "preflight: PDF identity check is not running ($canary); stopping"; exit 2; }
say "preflight: $canary"
# Vision OCR must run: the compiled helper is gitignored, so a new worktree
# has none, and every post image is then dropped from its card (the first
# checkpoint run, 2026-12-10). Link it from the main checkout.
if [ "$(uname)" = Darwin ]; then
  ocr="$(scripts/vision-ocr test/fixtures/ocr-canary.png 2>/dev/null)"
  printf '%s' "$ocr" | grep -q "canary" && printf '%s' "$ocr" | grep -q "0.62" || { say "preflight: scripts/vision-ocr missing or misreads the canary (ln -s <checkout>/scripts/vision-ocr scripts/vision-ocr); stopping"; exit 2; }
  say "preflight: Vision OCR reads the canary"
fi

# The claude CLI child needs the unattended token: a worktree has no auth.env
# unless it is linked, and the browser sign-in ends (Opus r20: every date would
# fail at sign-in and be skipped). Only the claude-cli backend needs it (Codex
# r22); the backend comes from the environment, else .env, else api (the
# builder's default). The token value is never read into the shell or printed.
backend="${LLM_BACKEND:-$(sed -nE 's/^[[:space:]]*(export[[:space:]]+)?LLM_BACKEND[[:space:]]*=[[:space:]]*["'\'']?([a-z-]+).*/\2/p' .env 2>/dev/null | tail -n 1)}"
if [ "${backend:-api}" = claude-cli ] && [ -z "${CLAUDE_CODE_OAUTH_TOKEN:-}" ] \
  && ! grep -qE '^[[:space:]]*(export[[:space:]]+)?CLAUDE_CODE_OAUTH_TOKEN[[:space:]]*=[[:space:]]*["'\'']?[^"'\''[:space:]#]' auth.env 2>/dev/null; then
  say "preflight: claude-cli backend and no token in auth.env (ln -s <checkout>/auth.env auth.env); stopping"
  exit 2
fi
say "preflight: LLM backend ${backend:-api}; unattended token checked"

# The nightly cron gets the claude-cli session from RERUN_PAUSE_FROM to 02:30
# (default 00:40). A retry after a usage limit waits too: on 2026-12-11 the
# checkpoint retried at 01:02 and the 1am build found no capacity left.
wait_for_cron() {
  while :; do
    hm=$(date +%H%M)
    from="${RERUN_PAUSE_FROM:-0040}"
    # The window may cross midnight (RERUN_PAUSE_FROM=2000 pauses 20:00-02:30).
    if [ "$from" -gt 0230 ]; then
      { [ "$hm" -ge "$from" ] || [ "$hm" -lt 0230 ]; } && { sleep 300; continue; }
    else
      [ "$hm" -ge "$from" ] && [ "$hm" -lt 0230 ] && { sleep 300; continue; }
    fi
    break
  done
}

# Commits left unpushed by an earlier run (a failed push, a restart) go first.
# After wait_for_cron is defined: push_main waits outside the cron window
# (Codex r23).
git fetch -q origin
if [ "${RERUN_NO_PUSH:-}" != "1" ] && [ "$(git rev-list --count origin/main..HEAD)" -gt 0 ]; then
  say "pushing $(git rev-list --count origin/main..HEAD) commit(s) left by an earlier run"
  push_main || exit 2
fi

# Before a wait of a day or more, push what is committed: with RERUN_PUSH_EVERY
# above the daily cap, the night's last date sat unpushed until the next night
# (2026-12-16: 05-19 committed at 02:42, pushed 24 h later). A failed push is
# retried at the next push point, as before.
push_before_wait() {
  [ "${since_push:-0}" -gt 0 ] || return 0
  push_main && since_push=0
  return 0
}

# The run day: the calendar date 2 h 30 min ago, so a day starts at 02:30.
run_day() { date -v-150M +%F 2>/dev/null || date -d '-150 min' +%F; }
# RERUN_PER_DAY: wait for the next run day when today's dates are used up.
wait_for_day_cap() {
  [ -n "${RERUN_PER_DAY:-}" ] || return 0
  local said=""
  while [ "$(grep -c "^$(run_day) " "$PER_DAY_LOG")" -ge "$RERUN_PER_DAY" ]; do
    [ -n "$said" ] || { push_before_wait; say "daily cap: $RERUN_PER_DAY dates started on run day $(run_day); waiting for 02:30"; said=1; }
    sleep 600
  done
}
# Whole days from run day $1 to run day $2 (YYYY-MM-DD). Both are read at noon
# UTC, so a DST change or the time of day never moves the count.
days_from() {
  local a b
  a=$(date -j -u -f '%F %H:%M:%S' "$1 12:00:00" +%s 2>/dev/null || date -u -d "$1 12:00:00" +%s) || return 1
  b=$(date -j -u -f '%F %H:%M:%S' "$2 12:00:00" +%s 2>/dev/null || date -u -d "$2 12:00:00" +%s) || return 1
  echo $(( (b - a) / 86400 ))
}
# RERUN_EVERY_DAYS: wait until N run days have passed since the last date started
# (the last line of per-day.txt).
wait_for_spacing() {
  [ -n "${RERUN_EVERY_DAYS:-}" ] || return 0
  local last gap said=""
  last=$(tail -n 1 "$PER_DAY_LOG" | cut -d' ' -f1)
  [ -n "$last" ] || return 0
  while :; do
    # An unreadable day waits too: a spacing that fails open would build every day.
    gap=$(days_from "$last" "$(run_day)") || gap=-1
    [ "$gap" -ge "$RERUN_EVERY_DAYS" ] && break
    [ -n "$said" ] || { push_before_wait; say "spacing: last date started on run day $last; next start $RERUN_EVERY_DAYS run days later, at 02:30"; said=1; }
    sleep 600
  done
}
# RERUN_ACCEPT_COUNT: is "$1:$2->$3" (date:live->new) an approved card count change?
count_approved() {
  # A quoted case match: an entry is never expanded as a glob (r18 S4).
  local list
  list=" $(printf '%s' "${RERUN_ACCEPT_COUNT:-}" | tr -s '[:space:]' ' ') "
  case "$list" in *" $1:$2->$3 "*) return 0 ;; esac
  return 1
}

# A held or failed date leaves the tree as it found it: the digest and notes
# come back, and a note the rebuild wrote under a NEW name (a changed meeting
# label) goes, or a later run of this date stages it (adv-b721de3).
reset_date() {
  git checkout -q -- "data/digests/$d.json" 2>/dev/null
  git checkout -q -- data/obsidian 2>/dev/null
  git clean -q -f -- "data/obsidian/$d*.md" 2>/dev/null
  # A date with no tracked digest (a hand-set RERUN_DATES) leaves an untracked
  # one that would stop a later merge (r16 LOW); the held copy is already in
  # $LOG_DIR.
  git clean -q -f -- "data/digests/$d.json" 2>/dev/null
  return 0
}

since_push=0
processed=0
for d in $DATES; do
  grep -qx "$d" "$DONE" && continue
  if [ -n "${RERUN_MAX_DATES:-}" ] && [ "$processed" -ge "$RERUN_MAX_DATES" ]; then
    say "stopping after $processed dates (RERUN_MAX_DATES): checkpoint"
    break
  fi
  processed=$((processed + 1))
  wait_for_day_cap
  wait_for_spacing
  wait_for_cron
  sync_main || true
  echo "$(run_day) $d" >> "$PER_DAY_LOG"
  before=$(cards_in "data/digests/$d.json")
  attempt=0
  rc=1
  while :; do
    attempt=$((attempt + 1))
    log="$LOG_DIR/$d.$attempt.log"
    say "$d: build attempt $attempt"
    npm run build:day --silent -- --date="$d" > "$log" 2>&1
    rc=$?
    [ $rc -eq 0 ] && break
    # The real CLI text: "You've hit your 5-hour limit · resets 11:30am" (Fable r2
    # C3.1: the old pattern matched none of three real failure logs). A repair
    # call at the limit stops the build with "session limit during repair".
    if grep -qiE "hit your ([0-9]+-hour |weekly |usage )?limit|usage limit|session limit|rate.?limit|\b429\b|limit reached|resets? (at |in )?[0-9]" "$log"; then
      say "$d: session limit; waiting 30 minutes"
      sleep 1800
      wait_for_cron
      attempt=$((attempt - 1))
      continue
    fi
    # A sign-in failure fails every date the same way: stop, do not skip.
    if grep -qiE "$SIGNIN_FAILED" "$log"; then
      say "$d: claude CLI sign-in failed ($log); stopping"
      reset_date
      drop_last_line "$PER_DAY_LOG"
      exit 2
    fi
    if [ $attempt -ge 2 ]; then
      say "$d: FAILED rc=$rc ($log)"
      echo "$d rc=$rc $log" >> "$FAILED"
      break
    fi
  done
  [ $rc -eq 0 ] || { reset_date; continue; }

  after=$(cards_in "data/digests/$d.json")
  if ! node -e 'const s=require("fs").readFileSync(require("path").resolve(process.argv[1]),"utf8");JSON.parse(s);if(/"(quotes|span|anchor)":/.test(s))process.exit(1)' "data/digests/$d.json"; then
    say "$d: REFUSED: a quote key reached the artifact"
    echo "$d quote-leak" >> "$FAILED"
    reset_date
    continue
  fi
  # The baseline is the LIVE site (origin/main), not this branch: a card the
  # curator unpublished must not come back, and a content-free card must not
  # be added (Fable checkpoint r4 P2: 05-18 and 05-30 each gained a card).
  git show "origin/main:data/digests/$d.json" > "$LOG_DIR/$d.live.json" 2>/dev/null || git show "HEAD:data/digests/$d.json" > "$LOG_DIR/$d.live.json" 2>/dev/null || : > "$LOG_DIR/$d.live.json"
  live=$(cards_in "$LOG_DIR/$d.live.json")
  if [ "$after" -ne "$live" ] && count_approved "$d" "$live" "$after"; then
    say "$d: card count $live (live) -> $after approved by RERUN_ACCEPT_COUNT"
  elif [ "$after" -ne "$live" ]; then
    say "$d: card count changed $live (live) -> $after; kept for review, not committed"
    echo "$d count $live->$after" >> "$FAILED"
    cp "data/digests/$d.json" "$LOG_DIR/$d.review.json"
    reset_date
    continue
  fi
  # A card that lost its result is held like a fallen card count (Fable r3 B3).
  if ! lostres="$(node scripts/lib/rerun-result-check.mjs "$LOG_DIR/$d.live.json" "data/digests/$d.json")"; then
    say "$d: a card lost its result; kept for review, not committed: $lostres"
    echo "$d lost-result" >> "$FAILED"
    cp "data/digests/$d.json" "$LOG_DIR/$d.review.json"
    reset_date
    continue
  fi
  git add "data/digests/$d.json"
  for f in data/obsidian/"$d"*.md; do [ -f "$f" ] && git add "$f"; done
  # Codex v066 branch: a rebuild that renames the day's note (a new meeting
  # label) deletes the old one; stage that deletion too, or the next
  # merge of origin/main stops on a dirty tree.
  git ls-files --deleted -- "data/obsidian/$d*.md" | while IFS= read -r f; do git rm -q --cached -- "$f"; done
  if git diff --cached --quiet; then
    say "$d: no change"
  else
    if git commit -q -m "content: v0.66 re-run $d ($after cards)"; then
      say "$d: committed ($before -> $after cards)"
      since_push=$((since_push + 1))
    else
      # A failed commit (a hook, signing) is not done: unstage, restore the
      # live files and hold the date, so no later commit carries it (Codex r18).
      say "$d: commit failed; held"
      echo "$d commit-failed" >> "$FAILED"
      # If the index cannot be reset (a held index.lock, a full disk), the
      # staged date would ride on the next date's commit: stop instead (r19).
      if ! git reset -q -- "data/digests/$d.json" data/obsidian || ! git diff --cached --quiet; then
        say "$d: commit failed and the index could not be reset; stopping"
        exit 2
      fi
      reset_date
      continue
    fi
  fi
  echo "$d" >> "$DONE"
  if [ $since_push -ge "$PUSH_EVERY" ]; then
    push_main && since_push=0
  fi
done
if [ $since_push -gt 0 ] && ! push_main; then
  say "rerun finished with unpushed commits"
  exit 1
fi
say "rerun finished: $(wc -l < "$DONE") done, $(wc -l < "$FAILED") failed"
