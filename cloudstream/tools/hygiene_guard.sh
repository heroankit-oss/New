#!/usr/bin/env bash
cd "$(dirname "$0")/.." || exit 1
fail=0
dirs="shared soryn/src/main/kotlin"
kt=$(find $dirs -type f -name '*.kt' 2>/dev/null)
js=$(find shared/src shared/assets soryn/src/main/assets -type f -name '*.js' -not -path '*/scrapers/*' 2>/dev/null)
all="$kt $js"
check() {
  local label="$1" pattern="$2" files="$3"
  [ -z "$files" ] && return
  if grep -nE "$pattern" $files; then
    echo "hygiene: $label" >&2
    fail=1
  fi
}
check "logging" 'Log\.[a-z]|println\(|console\.|printStackTrace|\bprint\(' "$all"
check "comments" '^\s*(//|/\*|\*)' "$all"
check "api_key" 'api_key' "$(echo "$all" | tr ' ' '\n' | grep -v 'TmdbAuth.kt')"
check "image proxy" 'wsrv\.nl' "$all"
check "direct app http" 'app\.(get|head|post)\(' "$(echo "$all" | tr ' ' '\n' | grep -v 'SorynWebSession.kt')"
check "baseClient" 'baseClient' "$(echo "$all" | tr ' ' '\n' | grep -v 'NetClient.kt')"
check "legacy markers" 'allowPrivateNetworks|killProcess|TMDB_PLACEHOLDER' "$all"
check "blanket no-proxy" 'Proxy\.NO_PROXY' "$all"
check "raw http" 'HttpURLConnection|openConnection|URL\(' "$(echo "$all" | tr ' ' '\n' | grep -v 'NetClient.kt')"
if [ "$fail" -ne 0 ]; then
  exit 1
fi
echo "hygiene guard ok"
