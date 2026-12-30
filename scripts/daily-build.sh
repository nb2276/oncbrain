#!/bin/bash
# Daily oncbrain pipeline. Runs from launchd at 1am local (or manually).
#
# Pipeline (v0.5+):
#   1. pull:telegram    — drain new bot messages into inbox_items queue
#   1b. watch:doi --check — v0.58.1: promote a watched DOI (Crossref resolved
#                         it but with no abstract yet) into inbox_items once a
#                         richer record appears, so step 2 picks it up tonight
#   1c. conf:abstracts --match --notify — v0.60: match still-watched DOIs
#                         against the meeting portal's abstract listings and DM
#                         the curator each new candidate (confirm-only; the
#                         curator's reply ingests it)
#   2. enrich:inbox     — process pending items (tweets enrich now; papers
#                         + slides land in v0.5 Phase B + C, deferred)
#   3. build:day        — regenerate yesterday's + today's digests
#                         (covers the late-evening-message case where a
#                          tweet sent at 11pm local got dated to yesterday)
#   4. rebuild:queued   — rebuild any PAST date whose enrichment gained richer
#                         data (a full-paper PDF merged figures onto an
#                         abstract-only study, a late conference slide)
#   4b. queue:rebuild   — queue any date whose step-3 build FAILED, so a later
#                         drain retries it after the window has moved past it
#   5. astro build      — static site
#   6. git commit/push  — ALWAYS to main (DigitalOcean deploys only main; if the
#                         working tree is parked on a feature branch overnight,
#                         content is published through a temp main worktree —
#                         see the branch guard in the publish stage)
#
# All output goes to ~/Library/Logs/oncbrain-cron.log.
#
# Failure semantics: the pipeline always runs to the end (a failed stage never
# aborts later stages — yesterday failing must not stop today building), but the
# script EXITS NON-ZERO if any critical stage failed. launchd records the exit
# status, so a silent ENOENT/build break shows up as `last exit code != 0` in
# `launchctl print` instead of masquerading as a healthy run. Critical stages:
# pull:telegram, enrich:inbox, build:day, astro build, git push. Non-critical:
# notify:curator.

# Date derivation for the publish/announce step (testable; see
# test/publish-dates.test.ts).
# shellcheck source=scripts/lib/publish-dates.sh
. "$(dirname "$0")/lib/publish-dates.sh"
# Backup alert when the nightly audit delivers nothing (test/audit-alert.test.ts).
# shellcheck source=scripts/lib/audit-alert.sh
. "$(dirname "$0")/lib/audit-alert.sh"

set -uo pipefail

# Tracks whether any critical stage failed. Checked at the very end → exit code.
FAILED=0
# Tracks specifically whether a build:day stage failed. Gates publishing: we must
# NOT auto-commit/push when a digest build failed, or a transient mid-pipeline
# failure (NCBI flake, LLM ENOENT) could publish a partial-day / stale-day state
# to the public site while the run still reports FAILED only via exit code.
DIGEST_FAILED=0
# Dates whose build:day stage failed this run. Queued for retry after the drain.
FAILED_BUILD_DATES=""

# Run a critical stage. Logs a loud failure line and flips FAILED, but does NOT
# abort — later stages still run so a single broken date doesn't sink the day.
critical() {
  local label="$1"; shift
  "$@"
  local rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "  ✗ $label FAILED (exit $rc)"
    FAILED=1
  fi
}

# Like critical(), but also flips DIGEST_FAILED so the publish stage can refuse
# to commit/push when any digest build failed (not just astro).
critical_digest() {
  local label="$1"; shift
  "$@"
  local rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "  ✗ $label FAILED (exit $rc)"
    FAILED=1
    DIGEST_FAILED=1
    return "$rc"
  fi
}

# One date's build:day, remembering the date when it fails.
build_day() {
  local date="$1"
  critical_digest "build:day $date" npm run build:day --silent -- --date="$date" \
    || FAILED_BUILD_DATES="$FAILED_BUILD_DATES $date"
}

# Resolve project root regardless of where script was invoked from.
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_DIR"

LOG_DIR="$HOME/Library/Logs"
mkdir -p "$LOG_DIR"
LOG_FILE="$LOG_DIR/oncbrain-cron.log"

# launchd runs with a minimal PATH. Add the locations npm/node/git/claude typically
# live. (The install script discovers Node + claude at install time and bakes their
# paths into the launchd plist, but we also extend here as belt-and-suspenders for
# manual invocations and stale plists.) ~/.local/bin is where the claude CLI lives;
# without it the claude-cli LLM backend spawns a bare `claude` that ENOENTs.
# ~/.bun/bin: the gstack pre-push hook (.git/hooks/pre-push) runs `bun`; without
# it every 1am push fails with "bun: command not found" (2026-10-18 and 10-19
# were built but stranded on the laptop).
export PATH="$HOME/.local/bin:$HOME/.bun/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"

# We deliberately do NOT source .env here. The Node scripts (tsx + dotenv/config)
# load it themselves with proper unquoted-value handling. Bash 'source' would
# choke on values containing spaces or commas (e.g. PUBLIC_SITE_NAME).

# Today and yesterday in LOCAL time (matches the bookmark_date convention used
# by Telegram ingest). macOS `date` syntax — different from GNU date.
TODAY="$(date +%Y-%m-%d)"
YESTERDAY="$(date -v-1d +%Y-%m-%d)"

# --- run logged ---
{
  echo ""
  echo "════════════════════════════════════════════════════════════"
  echo "$(date '+%Y-%m-%d %H:%M:%S %Z') — oncbrain daily build"
  echo "  project: $PROJECT_DIR"
  echo "  target dates: $YESTERDAY, $TODAY"
  # LLM_BACKEND usually lives in .env, which Node (not bash) loads — so bash can't
  # report the effective value. Show what bash sees, and the binary it resolves,
  # so an ENOENT class failure is diagnosable straight from the log header.
  echo "  LLM backend (bash-visible): ${LLM_BACKEND:-unset → Node resolves from .env}"
  echo "  claude:  ${CLAUDE_BIN:-$(command -v claude || echo 'NOT FOUND on PATH')}"
  echo "  node:    $(command -v node || echo 'NOT FOUND')  |  git: $(command -v git || echo 'NOT FOUND')"
  echo "════════════════════════════════════════════════════════════"

  # A run on main fast-forwards to origin first. The v0.66 corpus rerun pushes
  # to main from its own worktree, and this run commits and pushes without a
  # pull, so a checkout left behind builds on old code and its push is rejected
  # (2026-12-13). Best-effort: offline or diverged continues with local main,
  # and the push below reports loudly. (Git replaces a changed file with a new
  # one, so bash keeps reading the copy of this script it started with.)
  if [ "$(git symbolic-ref --short -q HEAD)" = main ]; then
    echo ""
    echo "→ Fast-forwarding main from origin"
    if ff_from_origin .; then
      echo "  main at $(git log --oneline -1 | cut -c1-70)"
    else
      echo "  ⚠ could not fast-forward main from origin (continuing with local main; the push merges it)"
    fi
  fi

  echo ""
  echo "→ Pulling Telegram → inbox"
  critical "pull:telegram" npm run pull:telegram --silent

  # v0.58: a watched DOI (Crossref resolved it, but with no abstract — an
  # Elsevier/Red Journal conference-abstract supplement, e.g.) getting a richer
  # record promotes into a normal inbox item right here, so enrich:inbox below
  # picks it up the SAME night. Best-effort: a miss here just means "check
  # again tomorrow," never a reason to skip the rest of the pipeline.
  echo ""
  echo "→ Checking DOI watchlist"
  npm run watch:doi --silent -- --check || echo "  ⚠ watch:doi --check exited non-zero (continuing)"

  echo ""
  echo "→ Matching watched DOIs against meeting portals"
  npm run conf:abstracts --silent -- --match --notify || echo "  ⚠ conf:abstracts --match exited non-zero (continuing)"

  # v0.61: drip locally staged PDFs (npm run ingest:local) into tonight's
  # inbox, INGEST_LOCAL_NIGHTLY (default 5) per night, dated today so tonight's
  # build:day picks them up. Before enrich so they enrich the same night.
  echo ""
  echo "→ Releasing staged local PDFs"
  npm run ingest:local --silent -- --release || echo "  ⚠ ingest:local --release exited non-zero (continuing)"

  echo ""
  echo "→ Enriching inbox items"
  critical "enrich:inbox" npm run enrich:inbox --silent

  echo ""
  echo "→ Building digests for $YESTERDAY"
  build_day "$YESTERDAY"

  echo ""
  echo "→ Building digests for $TODAY"
  build_day "$TODAY"

  echo ""
  echo "→ Rebuilding any dates queued by enrichment (richer re-sends: full-paper PDFs, late slides)"
  # Non-publish-gating: a queued OLD date that fails to rebuild keeps its last
  # published digest and stays queued for retry; it must not block committing
  # today's fresh build. `critical` surfaces failures in the exit code only.
  # --skip today+yesterday: the stages above already rebuilt those fresh, so the
  # drain drops (not re-runs) any queue entry for them (avoids a wasted double
  # build).
  critical "rebuild:queued" npm run rebuild:queued --silent -- --skip="$TODAY,$YESTERDAY"

  # A failed build strands its sources: the window above moves past the date by
  # the next night or the one after, and nothing else queues a date whose build
  # simply broke (TORPEdO, 2026-09-09: one session-limited build, five days
  # unpublished). Queue it for the drain.
  #
  # AFTER the drain, not before. Queued before, the drain would fail open on the
  # missing artifact (queuedAfterBuild) and retry in this same run — the same
  # session limit that just failed it, spending one of its three attempts.
  # Queued here, a failed TODAY is rebuilt by tomorrow's yesterday stage (whose
  # fresh artifact lets the drain drop the entry), and a failed YESTERDAY is
  # retried by tomorrow's drain.
  if [ -n "$FAILED_BUILD_DATES" ]; then
    echo ""
    echo "→ Queueing failed builds for retry"
    for d in $FAILED_BUILD_DATES; do
      critical "queue:rebuild $d" npm run queue:rebuild --silent -- --date="$d" --reason="nightly build:day failed"
    done
  fi

  echo ""
  echo "→ Building Astro site"
  if npm run build --silent; then
    ASTRO_OK=1
  else
    echo "  ✗ astro build FAILED; skipping commit"
    ASTRO_OK=0
    FAILED=1
  fi

  # A failed local astro build means the same build would break on DigitalOcean,
  # so don't commit/push content that would deploy a broken site. A failed
  # build:day means the digest content may be partial/stale, so we must not
  # auto-publish it either. Skip publishing in both cases (FAILED is already set),
  # but keep running so notify/exit-status still fire.
  CHANGED_DATES=""
  if [ "$ASTRO_OK" = 1 ] && [ "$DIGEST_FAILED" = 0 ]; then
    # BRANCH GUARD: content must ALWAYS land on main — DigitalOcean deploys only
    # main, so a digest committed to whatever branch happens to be checked out
    # never reaches the site (bit us 2026-07-08 and 2026-07-10: the repo sat on a
    # feature branch overnight and the auto commit stranded there). On main we
    # commit in place as before; on any other branch (or detached HEAD) we publish
    # through a throwaway main worktree instead — the working tree is left alone,
    # no branch switch under the curator's feet.
    CURRENT_BRANCH="$(git symbolic-ref --short -q HEAD || echo DETACHED)"
    if [ "$CURRENT_BRANCH" = "main" ]; then
      echo ""
      echo "→ Staging data/ for commit"
      git add data 2>/dev/null || true
      # Local-only vault content (filed PDFs, archived post images) must never
      # publish, even on a checkout whose .gitignore predates its rule.
      git reset -q -- data/obsidian/papers data/obsidian/media 2>/dev/null || true

      # Which digest dates actually changed this run? A late-evening tweet can land
      # on yesterday's date, so notifying only $TODAY would miss it. Derive the
      # changed dates from the staged digest files (capture before the commit).
      STAGED_DATES="$(staged_digest_dates .)"

      # Plus anything an EARLIER run committed but could not push. A failed push
      # clears the announce list (correct — nothing deployed), but leaves the
      # commit on local main. This run's push carries it, so this run has to
      # announce it or it deploys silently and is never announced at all.
      REMOTE_BASE="$(resolve_remote_base .)"
      BACKLOG_DATES="$(unpushed_digest_dates . "$REMOTE_BASE")"
      [ -n "$BACKLOG_DATES" ] && echo "  carrying $(echo "$BACKLOG_DATES" | wc -l | tr -d ' ') unpushed date(s) from an earlier run"
      CHANGED_DATES="$(union_dates "$STAGED_DATES" "$BACKLOG_DATES")"

      if git diff --cached --quiet -- data; then
        echo "  (no new digest content — nothing to commit)"
        # A backlog with nothing new to commit still needs pushing, or the
        # stranded date sits there until some future run happens to have content.
        if [ -n "$BACKLOG_DATES" ]; then
          echo "  → pushing the unpushed backlog"
          if push_main_with_catchup .; then
            echo "  pushed → DigitalOcean will auto-deploy"
          else
            echo "  ✗ git push FAILED — see git's error just above (a failing pre-push hook, a missing tool on PATH, or auth)"
            FAILED=1
            CHANGED_DATES=""
          fi
        fi
      else
        # Scope the commit to the data/ pathspec. Without it, a source file the
        # curator left staged the night before would ride along into the "auto"
        # commit and deploy to production. (The repo rule: stage explicit paths,
        # never let an unscoped commit sweep the whole index.)
        # The commit's exit status is load-bearing. A hook, a signing failure or a
        # stale index lock leaves the digest staged but UNCOMMITTED, and the push
        # below can still return 0 ("Everything up-to-date", or it carries only a
        # pre-existing backlog) — so without this the run announces a date that
        # never left the laptop.
        # Vault paths excluded from the PATHSPEC too: a pathspec commit takes the
        # working-tree content of any TRACKED file under it, staged or not.
        if ! git commit -m "auto: $TODAY 1am pull" -- data ':(exclude)data/obsidian/papers' ':(exclude)data/obsidian/media'; then
          echo "  ✗ git commit FAILED — nothing published"
          FAILED=1
          CHANGED_DATES=""
        elif push_main_with_catchup .; then
          echo "  pushed → DigitalOcean will auto-deploy"
        else
          echo "  ✗ git push FAILED — see git's error just above (a failing pre-push hook, a missing tool on PATH, or auth)"
          FAILED=1
          # Nothing reached DigitalOcean, so nothing is announceable. CHANGED_DATES
          # was captured BEFORE the push (it has to be — the commit clears the
          # index), so without this the run would go on to DM the curator and post
          # to the channel about dates still sitting on this laptop, linking pages
          # that do not exist. Same rule as the deploy-readiness gate: never
          # announce what is not published.
          CHANGED_DATES=""
        fi
      fi
    else
      echo ""
      echo "→ Branch guard: on '$CURRENT_BRANCH' — publishing content to main via temp worktree"
      PUBLISH_WT="$(mktemp -d "${TMPDIR:-/tmp}/oncbrain-publish.XXXXXX")"
      git worktree prune 2>/dev/null
      # mktemp already created the dir; worktree add needs it absent (or empty —
      # it is), so --force only covers the pre-existing-empty-dir case.
      if git worktree add --force "$PUBLISH_WT" main >/dev/null 2>&1; then
        # The catch-up push (push_main_with_catchup) builds the merged tree when
        # origin brought code; a fresh worktree has no dependencies, so it uses
        # this checkout's. The link is untracked and outside the data/ commit.
        [ -e "$PUBLISH_WT/node_modules" ] || ln -s "$PROJECT_DIR/node_modules" "$PUBLISH_WT/node_modules"
        # Best-effort: fast-forward local main to origin first so the push can't
        # fail non-FF just because a hand-fix was pushed from elsewhere. If the
        # fetch fails (offline) or main diverged, continue — the push below still
        # reports loudly on failure.
        if ! ff_from_origin "$PUBLISH_WT"; then
          echo "  ⚠ could not fast-forward main from origin (continuing with local main; the push merges it)"
        fi
        # Copy into the worktree ONLY what this pipeline can vouch for:
        #   (a) data/ files modified or created in this working tree — the fresh
        #       build output (status is ignore-aware, so filed PDFs / slide
        #       photos never publish: the IP boundary holds), and
        #   (b) data/ files committed on this branch that main lacks entirely —
        #       a digest a previous run stranded on the branch (self-heal).
        #       Additive only, so it can never regress main.
        # A file tracked on BOTH but differing is deliberately left alone: this
        # run didn't build it, the branch checkout may simply be stale, and
        # main's copy (e.g. a hand-fix pushed from a rescue worktree) must win.
        # Deletions never propagate either — unpublishing a day stays manual.
        git status --porcelain -uall -z -- data \
          | while IFS= read -r -d '' rec; do
              f="${rec:3}"
              [ -f "$f" ] || continue
              # Local-only vault content never publishes, ignore rule or not.
              case "$f" in data/obsidian/papers/*|data/obsidian/media/*) continue ;; esac
              mkdir -p "$PUBLISH_WT/$(dirname "$f")"
              cp "$f" "$PUBLISH_WT/$f"
            done
        git ls-files -z -- data \
          | while IFS= read -r -d '' f; do
              [ -f "$f" ] || continue
              case "$f" in data/obsidian/papers/*|data/obsidian/media/*) continue ;; esac
              if ! git -C "$PUBLISH_WT" cat-file -e "HEAD:$f" 2>/dev/null; then
                mkdir -p "$PUBLISH_WT/$(dirname "$f")"
                cp "$f" "$PUBLISH_WT/$f"
              fi
            done
        git -C "$PUBLISH_WT" add data 2>/dev/null || true

        # NEVER PUSH A DELETION TO MAIN.
        #
        # Everything above copies THIS checkout's artifacts over main's. When the
        # cron runs on a feature branch, that checkout's baseline can be older
        # than main: a card main published after the branch was cut is absent
        # from the branch's artifact AND from the rebuild, so nothing upstream
        # notices, and the copy silently removes it. The same push carries a
        # Phase 1 merge (two cards collapsed into one, no casualty recorded) and
        # a rename whose dedup key is null — three mechanisms, one symptom.
        #
        # So ask the question here, where both versions exist and the mechanism
        # does not matter: does this artifact remove a study main already has?
        # A withheld date is restored to main's copy; the rest of the run
        # publishes normally.
        if ! npx tsx build/verify-publish.ts --worktree="$PUBLISH_WT"; then
          echo "  ⚠ publish verification errored — continuing (it withholds, it does not gate)"
        fi

        STAGED_DATES="$(staged_digest_dates "$PUBLISH_WT")"
        # Same backlog rule as the on-main path. The worktree checked out main and
        # only fast-forwarded it, so any commit an earlier run stranded on main is
        # still here and still unpushed.
        WT_BASE="$(resolve_remote_base "$PUBLISH_WT")"
        BACKLOG_DATES="$(unpushed_digest_dates "$PUBLISH_WT" "$WT_BASE")"
        [ -n "$BACKLOG_DATES" ] && echo "  carrying $(echo "$BACKLOG_DATES" | wc -l | tr -d ' ') unpushed date(s) from an earlier run"
        CHANGED_DATES="$(union_dates "$STAGED_DATES" "$BACKLOG_DATES")"

        if git -C "$PUBLISH_WT" diff --cached --quiet -- data; then
          echo "  (no new digest content vs main — nothing to commit)"
          if [ -n "$BACKLOG_DATES" ]; then
            echo "  → pushing the unpushed backlog"
            if push_main_with_catchup "$PUBLISH_WT"; then
              echo "  pushed main → DigitalOcean will auto-deploy"
            else
              echo "  ✗ git push FAILED — see git's error just above (a failing pre-push hook, a missing tool on PATH, or auth)"
              FAILED=1
              CHANGED_DATES=""
            fi
          fi
        else
          # Same rule as the on-main path: an uncommitted-but-staged digest with a
          # succeeding push would be announced without ever deploying.
          if ! git -C "$PUBLISH_WT" commit -m "auto: $TODAY 1am pull" -- data ':(exclude)data/obsidian/papers' ':(exclude)data/obsidian/media'; then
            echo "  ✗ git commit FAILED — nothing published"
            FAILED=1
            CHANGED_DATES=""
          elif push_main_with_catchup "$PUBLISH_WT"; then
            echo "  pushed main → DigitalOcean will auto-deploy"
          else
            echo "  ✗ git push FAILED — see git's error just above (a failing pre-push hook, a missing tool on PATH, or auth)"
            FAILED=1
            # Same guard as the on-main path: nothing deployed, so nothing is
            # announceable. Without this the run announces dates that never left
            # the laptop.
            CHANGED_DATES=""
          fi
        fi
        git worktree remove --force "$PUBLISH_WT" 2>/dev/null \
          || echo "  ⚠ could not remove temp worktree at $PUBLISH_WT"
      else
        echo "  ✗ could not create a main worktree — content NOT published"
        rmdir "$PUBLISH_WT" 2>/dev/null
        FAILED=1
        CHANGED_DATES=""
      fi
    fi
  elif [ "$DIGEST_FAILED" = 1 ]; then
    echo ""
    echo "  ✗ a build:day stage failed — skipping commit/push (no auto-publish of a partial/stale day; build manually + studio-publish)"
  fi

  # ANNOUNCE only the dates this run freshly curated: today + yesterday. A date
  # rebuilt from the rebuild_queue (a late PDF/slide upgrading a PAST study) is
  # also in CHANGED_DATES and still gets committed + deployed, but re-DMing the
  # curator and re-posting a weeks-old date to the public channel as if new is
  # wrong (adversarial-review #A1). So filter to today/yesterday for the
  # announcements while keeping the full commit above.
  ANNOUNCE_DATES=""
  for d in $CHANGED_DATES; do
    if [ "$d" = "$TODAY" ] || [ "$d" = "$YESTERDAY" ]; then
      ANNOUNCE_DATES="$ANNOUNCE_DATES $d"
    fi
  done

  echo ""
  echo "→ Notifying curator"
  if [ -z "$ANNOUNCE_DATES" ]; then
    echo "  (no fresh today/yesterday digest — nothing to notify)"
  else
    for d in $ANNOUNCE_DATES; do
      echo "  → $d"
      npm run notify:curator --silent -- --date="$d" || echo "  ⚠ notify:curator $d exited non-zero (continuing)"
    done
  fi

  # T5 distribution: post each freshly-curated digest to the public Telegram
  # channel. No-op until TELEGRAM_CHANNEL_ID is set (notify:channel self-skips),
  # so this is safe to ship before the channel exists.
  echo ""
  echo "→ Posting to channel"
  if [ -z "$ANNOUNCE_DATES" ]; then
    echo "  (no fresh today/yesterday digest — nothing to post)"
  else
    for d in $ANNOUNCE_DATES; do
      echo "  → $d"
      npm run notify:channel --silent -- --date="$d" || echo "  ⚠ notify:channel $d exited non-zero (continuing)"
    done
  fi

  # Nightly audit: check what each step LEFT BEHIND (OCR'd images, enriched
  # sources, text from PDFs, sources on cards, published artifacts, the live
  # page, this run's log) and DM the curator every night. Exit codes alone
  # missed 38 nights of failed OCR (2026-11-02 to 12-09). Runs last so it reads
  # the whole run's log; never stops the run.
  echo ""
  echo "→ Nightly audit"
  if ! npm run audit:nightly --silent -- --notify --log="$LOG_FILE"; then
    echo "  audit found failures or did not finish (see the lines above)"
    FAILED=1
  fi
  # The audit prints "audit: DM sent" only after Telegram took its message. No
  # such line in this run's log (it crashed, or the network was down) means the
  # curator heard nothing, so the backup alert goes out without node.
  if ! declare -F send_audit_alert >/dev/null; then
    echo "  ✗ scripts/lib/audit-alert.sh did not load: cannot tell whether the audit report was delivered"
    FAILED=1
    osascript -e 'display notification "The backup alert did not load. See ~/Library/Logs/oncbrain-cron.log" with title "oncbrain 1am run failed"' >/dev/null 2>&1
  elif ! audit_delivered "$LOG_FILE"; then
    echo "  the audit report was not delivered"
    FAILED=1
    send_audit_alert "$PROJECT_DIR" "$LOG_FILE" "$TODAY"
  fi

  echo ""
  if [ "$FAILED" -ne 0 ]; then
    echo "✗ Done WITH FAILURES at $(date '+%Y-%m-%d %H:%M:%S %Z') — see ✗ lines above"
  else
    echo "✓ Done at $(date '+%Y-%m-%d %H:%M:%S %Z')"
  fi
} >>"$LOG_FILE" 2>&1

exit "$FAILED"
