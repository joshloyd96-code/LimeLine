#!/bin/bash
# Asks for a TfL app key in a Mac pop-up, checks it with TfL, then stores it as the Worker secret TFL_APP_KEY.
# The key is never printed.
set -u
cd "$(dirname "$0")/.." || exit 1

ask() { osascript - "$1" <<'A'
on run argv
  activate
  set r to display dialog (item 1 of argv) default answer "" with hidden answer buttons {"Cancel", "Save key"} default button "Save key" cancel button "Cancel" with title "LimeLine: add TfL key"
  return text returned of r
end run
A
}
tell_user() { osascript - "$1" <<'A' >/dev/null
on run argv
  activate
  display dialog (item 1 of argv) buttons {"OK"} default button "OK" with title "LimeLine: add TfL key" giving up after 60
end run
A
}

message='Paste your new TfL primary key here with Cmd+V, then click Save key. It will show as dots.'
while true; do
  typed=$(ask "$message" 2>/dev/null) || { echo 'Cancelled. Nothing was changed.'; exit 2; }
  # TfL keys are 32 hexadecimal characters.
  key=$(printf '%s' "$typed" | LC_ALL=C tr -d '[:space:]')
  if ! [[ "$key" =~ ^[0-9a-fA-F]{32}$ ]]; then
    echo "Entry rejected: ${#key} characters, expected 32."
    message="That was ${#key} characters, but a TfL key has 32. Click Show on the TfL page, copy the whole key and paste it here."; continue
  fi
  # The header goes through stdin so the key is not in curl's arguments.
  status=$(printf 'header = "app_key: %s"\n' "$key" | curl -sS --max-time 20 -o /dev/null -w '%{http_code}' --config - https://api.tfl.gov.uk/Line/Mode/tube)
  if [ "$status" != 200 ]; then
    echo "TfL did not accept the key (status $status)."
    message="TfL did not accept that key (status $status). If you have just regenerated it, wait a minute, then paste it again."; continue
  fi
  echo 'TfL accepted the key. Saving it to Cloudflare...'
  if ./node_modules/.bin/cf workers secrets update TFL_APP_KEY --worker limeline --type secret_text --text "$key" >/dev/null 2>&1; then
    echo 'Saved.'; tell_user 'Done. LimeLine is now using your TfL key.'; exit 0
  fi
  echo 'Cloudflare did not save the key.'; tell_user 'TfL accepted the key, but Cloudflare did not save it. Go back to Claude, which can see what happened.'; exit 1
done
