# shellcheck shell=bash
# Backup alert for the 1am run. Sourced by scripts/daily-build.sh.
#
# The nightly audit is the only message that says a run went wrong, and it is a
# node program that reads the same checkout and database as every other step. On
# 2026-12-28 and 12-29 Dropbox had made source files online-only, node could
# not read them, and the audit died with the steps it checks: nothing was sent
# and the log still said "DM sent". This path uses only bash, awk and curl.

# One value from a .env file. Prints nothing when the file or key is missing.
# Handles surrounding quotes and a trailing CR; the values read here (a bot
# token, numeric ids) hold no spaces or '#'.
env_value() { # <file> <key>
  awk -v k="$2" '
    index($0, k "=") == 1 { v = substr($0, length(k) + 2) }
    END { gsub(/^[ \t"\047]+|[ \t\r"\047]+$/, "", v); printf "%s", v }
  ' "$1" 2>/dev/null
}

# The failure lines of the current (last) run in the cron log. launchd runs with
# no UTF-8 locale, so the cut can split a character; Telegram refuses a message
# with a broken one, and iconv drops it.
last_run_failures() { # <log file>
  awk '
    /— oncbrain daily build$/ { n = 0 }
    /✗/ { sub(/^[ \t]+/, ""); line[++n] = substr($0, 1, 120) }
    END { for (i = 1; i <= n && i <= 10; i++) print line[i]; if (n > 10) print "(" n - 10 " more)" }
  ' "$1" 2>/dev/null | iconv -c -f UTF-8 -t UTF-8
}

# Tell the curator that the audit did not deliver its report. Telegram first,
# then a notification on this Mac. The token goes to curl on stdin, never in
# its arguments, where `ps` would show it. Returns non-zero when Telegram did
# not take the message.
send_audit_alert() { # <project dir> <log file> <date>
  local token chat text failures
  token="$(env_value "$1/.env" TELEGRAM_BOT_TOKEN)"
  chat="$(env_value "$1/.env" TELEGRAM_ALLOWED_CHAT_IDS)"
  chat="${chat%%,*}"
  failures="$(last_run_failures "$2")"
  text="❌ oncbrain 1am run $3: the nightly audit sent no report.
${failures:-No ✗ line in the log before the audit.}
Log: ~/Library/Logs/oncbrain-cron.log"

  if [ -n "$token" ] && [ -n "$chat" ]; then
    if printf 'url = "https://api.telegram.org/bot%s/sendMessage"\n' "$token" \
      | curl --config - --silent --show-error --fail --output /dev/null \
          --max-time 30 --retry 4 --retry-delay "${ALERT_RETRY_DELAY:-30}" --retry-all-errors \
          --data-urlencode "chat_id=$chat" --data-urlencode "text=$text"; then
      echo "  backup alert sent"
      return 0
    fi
    echo "  backup alert: Telegram did not accept the message"
  else
    echo "  backup alert: no bot token or curator chat id in .env"
  fi
  osascript -e 'display notification "The nightly audit sent no report. See ~/Library/Logs/oncbrain-cron.log" with title "oncbrain 1am run failed"' >/dev/null 2>&1 || true
  return 1
}
