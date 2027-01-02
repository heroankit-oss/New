#!/usr/bin/env bash
cd "$(dirname "$0")/.." || exit 1
if grep -rnE "android\.webkit|WebView|EclipsiaCf" --include=*.kt --include=*.kts --include=*.js \
     soryn shared 2>/dev/null | grep -v "src/main/assets/scrapers/"; then
  echo "WebView / Cloudflare solver code found (CF cookies as pasted data are allowed, embedded solvers are not)" >&2
  exit 1
fi
echo "no-WebView guard ok"
