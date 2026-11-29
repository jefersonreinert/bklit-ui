#!/bin/bash
# Opens the Lightspeed Backoffice login in a normal (not automated) browser
# on a temporary remote screen so a PERSON can tick Cloudflare's
# "Verify you are human" and log in. The session is saved in the sync's
# browser profile; the sync then runs on its own until Lightspeed ends it.
#
#   sudo ./login.sh [profile]  start: prints a link and a one-time screen password
#                          (profile: browser profile of the bar's Lightspeed
#                          login, default /var/lib/lightspeed-sync/profile)
#   sudo ./login.sh stop   close the browser, the screen and the link
set -euo pipefail
PROFILE=${LSB_PROFILE:-/var/lib/lightspeed-sync/profile}
case "${1:-}" in /*) PROFILE=$1;; esac
RUN=/run/lightspeed-login
CHROME=${LSB_CHROME:-$(ls -d /root/.cache/ms-playwright/chromium-*/chrome-linux/chrome | tail -1)}
mkdir -p "$RUN"

stop() {
  for f in chrome cloudflared websockify x11vnc xvfb; do
    [ -f "$RUN/$f.pid" ] && kill "$(cat "$RUN/$f.pid")" 2>/dev/null || true
    rm -f "$RUN/$f.pid"
  done
}
if [ "${1:-}" = stop ]; then stop; echo "login screen closed"; exit 0; fi
stop
systemctl stop lightspeed-sync.timer   # don't share the profile while logging in

PW=$(head -c 64 /dev/urandom | tr -dc a-z0-9 | head -c 8)
Xvfb :7 -screen 0 900x1300x24 -nolisten tcp >/dev/null 2>&1 & echo $! >"$RUN/xvfb.pid"
sleep 1
x11vnc -display :7 -passwd "$PW" -forever -shared -localhost -rfbport 5907 -noipv6 -quiet >/dev/null 2>&1 & echo $! >"$RUN/x11vnc.pid"
websockify --web /usr/share/novnc 127.0.0.1:6087 localhost:5907 >/dev/null 2>&1 & echo $! >"$RUN/websockify.pid"
cloudflared tunnel --no-autoupdate --url http://127.0.0.1:6087 >"$RUN/cf.log" 2>&1 & echo $! >"$RUN/cloudflared.pid"
DISPLAY=:7 "$CHROME" --no-sandbox --test-type --user-data-dir="$PROFILE" --no-first-run \
  --no-default-browser-check --window-position=0,0 --window-size=900,1300 \
  https://pos-admin.lsk.lightspeed.app/ >/dev/null 2>&1 & echo $! >"$RUN/chrome.pid"
for _ in $(seq 1 30); do URL=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' "$RUN/cf.log" | head -1 || true); [ -n "$URL" ] && break; sleep 1; done
echo "Open on the phone: $URL/vnc.html  (screen password: $PW)"
echo "After logging in run: sudo $0 stop && sudo systemctl start lightspeed-sync.timer"
