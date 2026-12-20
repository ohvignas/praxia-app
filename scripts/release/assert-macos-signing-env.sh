#!/usr/bin/env bash
set -euo pipefail

required_env() {
  local name="$1"
  if [ -z "${!name:-}" ]; then
    echo "$name is required for production macOS signing" >&2
    exit 1
  fi
}

required_env APPLE_ID
required_env APPLE_TEAM_ID
required_env APPLE_APP_SPECIFIC_PASSWORD

# Le certificat « Developer ID Application » peut venir de deux sources :
#   1. déjà importé dans le trousseau de la session, OU
#   2. fourni à electron-builder via CSC_LINK (chemin ou base64 du .p12) +
#      CSC_KEY_PASSWORD, qu'il importe dans un trousseau temporaire au build.
# On accepte l'une ou l'autre ; on n'affiche JAMAIS la valeur des secrets.
if [ -n "${CSC_LINK:-}" ]; then
  if [ -z "${CSC_KEY_PASSWORD:-}" ]; then
    echo "CSC_LINK is set but CSC_KEY_PASSWORD is missing (the .p12 password)" >&2
    exit 1
  fi
  echo "macOS signing environment OK (cert provided via CSC_LINK)"
elif security find-identity -v -p codesigning | grep -q "Developer ID Application"; then
  echo "macOS signing environment OK (cert found in keychain)"
else
  echo "No Developer ID Application certificate found: import it into the keychain, or set CSC_LINK (+ CSC_KEY_PASSWORD)" >&2
  exit 1
fi
