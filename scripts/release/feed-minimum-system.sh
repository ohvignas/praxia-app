#!/usr/bin/env bash
# Version minimale de macOS dans le feed d'auto-update (latest-mac.yml).
#
# electron-builder 25 écrit mac.minimumSystemVersion dans l'Info.plist
# (LSMinimumSystemVersion) mais PAS dans latest-mac.yml. Sans ce champ, une app
# déjà installée sur un macOS trop ancien télécharge la mise à jour puis ne peut
# plus démarrer. electron-updater compare le champ à os.release(), c'est-à-dire à
# la version du noyau Darwin : macOS 14 = Darwin 23.0.0.
#
# À garder cohérent avec packages/desktop/electron-builder.yml (mac.minimumSystemVersion),
# ce que vérifie scripts/release/tests/feed-minimum-system.test.sh.
#
# Usage : source ce fichier, ou `feed-minimum-system.sh set|check <latest-mac.yml>`.

PRAXIA_MIN_DARWIN_VERSION="23.0.0"

set_feed_minimum_system_version() {
  local feed="$1" tmp
  [ -f "$feed" ] || { echo "feed introuvable : $feed" >&2; return 1; }
  tmp="$(mktemp "${TMPDIR:-/tmp}/feed-min.XXXXXX")"
  grep -v '^minimumSystemVersion:' "$feed" >"$tmp" || true
  printf 'minimumSystemVersion: %s\n' "$PRAXIA_MIN_DARWIN_VERSION" >>"$tmp"
  cat "$tmp" >"$feed"
  rm -f "$tmp"
}

check_feed_minimum_system_version() {
  local feed="$1"
  if ! grep -qx "minimumSystemVersion: $PRAXIA_MIN_DARWIN_VERSION" "$feed"; then
    echo "latest-mac.yml sans « minimumSystemVersion: $PRAXIA_MIN_DARWIN_VERSION » (version Darwin) : $feed" >&2
    return 1
  fi
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  set -euo pipefail
  case "${1:-}" in
    set) set_feed_minimum_system_version "$2" ;;
    check) check_feed_minimum_system_version "$2" ;;
    *) echo "usage : $0 set|check <latest-mac.yml>" >&2; exit 2 ;;
  esac
fi
