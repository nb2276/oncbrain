# shellcheck shell=bash
# Backup alert for the 1am run. Sourced by scripts/daily-build.sh.
#
# The nightly audit is the only message that says a run went wrong, and it is a
# node program that reads the same checkout and database as every other step. On
# 2026-12-28 and 12-29 Dropbox had made source files online-only, node could
# not read them, and the audit died with the steps it checks: nothing was sent
# and the log still said "DM sent". This path uses only bash, awk and curl.

# One value from a .env file, read as dotenv reads it for the forms this file
# can hold: an optional `export`, spaces around `=`, quotes, a trailing comment
# or CR. The values read here (a bot token, numeric ids) hold no spaces.
# Prints nothing when the file or key is missing.
env_value() { # <file> <key>
  LC_ALL=C awk -v k="$2" '
    { l = $0; sub(/^[ \t]*(export[ \t]+)?/, "", l) }
    index(l, k) == 1 {
      l = substr(l, length(k) + 1)
      if (sub(/^[ \t]*=[ \t]*/, "", l)) { sub(/[ \t]+#.*$/, "", l); gsub(/^["\047]+|[ \t\r"\047]+$/, "", l); v = l }
    }
    END { printf "%s", v }
  ' "$1" 2>/dev/null
}

# True when the current (last) run in the cron log says the audit's DM went out.
audit_delivered() { # <log file>
  LC_ALL=C awk '
    /— oncbrain daily build$/ { sent = 0 }
    $0 == "audit: DM sent" { sent = 1 }
    END { exit !sent }
  ' "$1" 2>/dev/null
}

# The failure lines of the current (last) run in the cron log. "✗ run log:" is
# the audit repeating a line that is already here. LC_ALL=C: an invalid byte in
# the log stops awk in a UTF-8 locale. The cut can then split a character, which
# Telegram refuses, so iconv drops a broken one.
last_run_failures() { # <log file>
  LC_ALL=C awk '
    /— oncbrain daily build$/ { n = 0 }
    /✗/ && !/✗ (\*\*)?run log/ { sub(/^[ \t]+/, ""); line[++n] = substr($0, 1, 120) }
    END { for (i = 1; i <= n && i <= 20; i++) print line[i]; if (n > 20) print "(" n - 20 " more)" }
  ' "$1" 2>/dev/null | iconv -c -f UTF-8 -t UTF-8
}

# Tell the curator that the audit did not deliver its report. Telegram first,
# then a notification on this Mac. The token goes to curl on stdin, never in
# its arguments, where `ps` would show it; -q (must be first) ignores ~/.curlrc,
# whose settings could print the URL into the log. Returns non-zero when Telegram did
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
      | curl -q --config - --silent --show-error --fail --output /dev/null \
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
