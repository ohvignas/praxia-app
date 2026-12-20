#!/usr/bin/env bash
# Le feed d'auto-update porte la version minimale de macOS, en version Darwin.
# electron-updater (6.3.9 dans 0.1.8) compare `minimumSystemVersion` du feed à
# os.release(), c'est-à-dire au noyau Darwin : macOS 14 = Darwin 23.
# Usage : bash scripts/release/tests/feed-minimum-system.test.sh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd)"
# shellcheck source=../feed-minimum-system.sh
source "$SCRIPT_DIR/../feed-minimum-system.sh"

work="$(mktemp -d "${TMPDIR:-/tmp}/feed-min.XXXXXX")"
trap 'rm -rf "$work"' EXIT
pass=0
fail=0
ok() { echo "PASS: $*"; pass=$((pass + 1)); }
ko() { echo "FAIL: $*"; fail=$((fail + 1)); }

feed() {
  printf 'version: 0.2.0\nfiles:\n  - url: Praxia-0.2.0-arm64-mac.zip\n    sha512: abc\n    size: 10\npath: Praxia-0.2.0-arm64-mac.zip\nsha512: abc\nreleaseDate: "2026-11-24T00:00:00.000Z"\n' >"$1"
}

# 1. Ajout : le champ apparaît une fois, en Darwin, le reste du feed est intact.
f="$work/a.yml"; feed "$f"; before="$(cat "$f")"
set_feed_minimum_system_version "$f"
if [ "$(grep -c '^minimumSystemVersion:' "$f")" = 1 ] && grep -qx "minimumSystemVersion: $PRAXIA_MIN_DARWIN_VERSION" "$f"; then
  ok "champ ajouté une fois ($PRAXIA_MIN_DARWIN_VERSION)"
else
  ko "champ absent ou dupliqué"; cat "$f"
fi
if [ "$(grep -v '^minimumSystemVersion:' "$f")" = "$before" ]; then ok "reste du feed intact"; else ko "feed modifié ailleurs"; fi

# 2. Idempotent et remplace une ancienne valeur.
f="$work/b.yml"; feed "$f"; echo "minimumSystemVersion: 21.0.0" >>"$f"
set_feed_minimum_system_version "$f"; set_feed_minimum_system_version "$f"
if [ "$(grep -c '^minimumSystemVersion:' "$f")" = 1 ] && grep -qx "minimumSystemVersion: $PRAXIA_MIN_DARWIN_VERSION" "$f"; then
  ok "ancienne valeur remplacée, pas de doublon"
else
  ko "remplacement"; cat "$f"
fi

# 3. Contrôle avant publication.
f="$work/c.yml"; feed "$f"
if check_feed_minimum_system_version "$f" 2>/dev/null; then ko "feed sans minimum accepté"; else ok "feed sans minimum refusé"; fi
echo "minimumSystemVersion: 14.0" >>"$f"
if check_feed_minimum_system_version "$f" 2>/dev/null; then ko "minimum en version macOS (14.0) accepté"; else ok "minimum en version macOS refusé (il faut Darwin)"; fi
set_feed_minimum_system_version "$f"
if check_feed_minimum_system_version "$f"; then ok "feed avec minimum Darwin accepté"; else ko "feed correct refusé"; fi

# 4. Cohérence avec electron-builder.yml : Darwin = macOS + 9, et LSMinimumSystemVersion posé.
mac_min="$(sed -nE 's/^  minimumSystemVersion:[[:space:]]*"?([0-9]+)(\.[0-9]+)*"?.*/\1/p' "$ROOT/packages/desktop/electron-builder.yml")"
darwin_major="${PRAXIA_MIN_DARWIN_VERSION%%.*}"
if [ -n "$mac_min" ] && [ "$((mac_min + 9))" = "$darwin_major" ]; then
  ok "electron-builder mac.minimumSystemVersion=$mac_min ↔ Darwin $darwin_major"
else
  ko "electron-builder mac.minimumSystemVersion='${mac_min}' incohérent avec Darwin $darwin_major"
fi

echo
echo "Résultat : $pass PASS, $fail FAIL"
[ "$fail" -eq 0 ]
