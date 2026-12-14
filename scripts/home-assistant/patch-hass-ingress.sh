#!/usr/bin/env bash
# patch-hass-ingress.sh — re-apply the lab's one-line patch to the hand-installed
# hass_ingress custom integration (/config/custom_components/ingress on the HA PVC).
#
# Why: the Music Assistant sidebar panel (package music_assistant_panel.yaml) is an
# iframe on HA's own origin. HA's /auth/authorize page reads its query string from the
# "main window": itself only if window.name == "ha-main-window", otherwise parent/top.
# Inside the hass_ingress iframe that is the outer /music_assistant page, which has no
# redirect_uri, so MA's "Sign in with Home Assistant" showed "Invalid redirect URI".
# Naming the panel iframe "ha-main-window" makes the sign-in page read its own address.
#
# The patch also bumps the manifest version (1.4.0 -> 1.4.0-ma.1) because the panel
# module URL is entrypoint.js?v=<version>; without a new URL, browsers and the HA app
# keep the cached unpatched file. HA must restart after a version bump.
#
# Idempotent. Run again after reinstalling/upgrading hass_ingress (and adjust the
# version string). Usage: scripts/home-assistant/patch-hass-ingress.sh
set -euo pipefail
NS=home-assistant
EXEC=(kubectl -n "$NS" exec deploy/home-assistant -c app --)
DIR=/config/custom_components/ingress

"${EXEC[@]}" sh -c "
  set -e
  cd $DIR
  if grep -q '<iframe name=\"ha-main-window\"' www/entrypoint.js; then
    echo 'entrypoint.js already patched'
  else
    sed -i 's|<iframe \${u?|<iframe name=\"ha-main-window\" \${u?|' www/entrypoint.js
    grep -q '<iframe name=\"ha-main-window\"' www/entrypoint.js || { echo 'patch did not apply (upstream code changed?)'; exit 1; }
    echo 'entrypoint.js patched'
  fi
  if grep -q '\"version\": \"[0-9.]*\"' manifest.json; then
    sed -i 's/\"version\": \"\([0-9.]*\)\"/\"version\": \"\1-ma.1\"/' manifest.json
    echo 'manifest version bumped:'; grep version manifest.json
    echo 'RESTART HOME ASSISTANT so the panel loads the new module URL.'
  else
    echo 'manifest version already bumped:'; grep version manifest.json
  fi
"
