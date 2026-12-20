#!/usr/bin/env bash
set -euo pipefail

# Charge les identifiants de signature/notarisation depuis un fichier local HORS-REPO
# s'il existe (jamais commité, chmod 600) : APPLE_ID, APPLE_TEAM_ID,
# APPLE_APP_SPECIFIC_PASSWORD, PRAXIA_LEGAL_PACK_REPOSITORY. Évite de les ré-exporter à
# chaque build. Chemin par défaut surchargé par PRAXIA_SIGNING_ENV. Voir le runbook
# docs/ops/macos-signing-notarization.md.
SIGNING_ENV="${PRAXIA_SIGNING_ENV:-$HOME/.config/praxia/macos-signing.env}"
if [ -f "$SIGNING_ENV" ]; then
  set -a
  # shellcheck disable=SC1090
  . "$SIGNING_ENV"
  set +a
fi

REPOSITORY_URL="${PRAXIA_LEGAL_PACK_REPOSITORY:?set PRAXIA_LEGAL_PACK_REPOSITORY to https://<domain>/packs}"
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd "$script_dir/../.." && pwd)"

cd "$repo_root"

case "$REPOSITORY_URL" in
  https://*/packs) ;;
  *) echo "PRAXIA_LEGAL_PACK_REPOSITORY must be HTTPS and end with /packs" >&2; exit 1 ;;
esac

available_kb="$(df -Pk packages/desktop | awk 'NR==2 {print $4}')"
if [ "$available_kb" -lt 15728640 ]; then
  echo "At least 15 GB free disk is required to build the production DMG" >&2
  exit 1
fi

scripts/release/assert-macos-signing-env.sh

repository_resource="packages/desktop/resources/legal-packs/repository-url.txt"
repository_backup=""
if [ -f "$repository_resource" ]; then
  repository_backup="$(mktemp "${TMPDIR:-/tmp}/praxia-repository-url.XXXXXX")"
  cp "$repository_resource" "$repository_backup"
fi

restore_repository_resource_on_failure() {
  local status="$?"
  if [ "$status" -eq 0 ]; then
    [ -z "$repository_backup" ] || rm -f "$repository_backup"
    return 0
  fi
  if [ -n "$repository_backup" ]; then
    mkdir -p "$(dirname "$repository_resource")"
    mv "$repository_backup" "$repository_resource"
  else
    rm -f "$repository_resource"
  fi
}
trap restore_repository_resource_on_failure EXIT

scripts/release/write-legal-repository-url.sh "$REPOSITORY_URL"

pnpm --filter @praxia/desktop exec ../../scripts/assert-no-packaged-env.sh
pnpm --filter @praxia/desktop fetch:ollama
# `@praxia/desktop...` (avec `...`) = desktop + ses dépendances workspace. Sans ça,
# `--filter @praxia/desktop build` NE rebuild PAS legal-knowledge/etc. → un dist de
# dep périmé reste figé dans app.asar (schéma manifest obsolète, ex. `additionalTiers`
# absent → strippé au parse → « legal pack signature invalid » sur un pack tiered).
pnpm --filter "@praxia/desktop..." build
pnpm --filter @praxia/desktop prepare:document-runtime
pnpm --filter @praxia/desktop prepare:mcp-cabinet
scripts/assert-no-packaged-env.sh packages/desktop/resources packages/desktop/dist-runtime

# Force une VRAIE recompilation ABI Electron des modules natifs : un
# `prebuild-install` (ABI Node, pour les tests) peut remplacer le binaire sans
# invalider le cache d'electron-rebuild => l'app embarquerait un .node ABI Node
# et le backend (ELECTRON_RUN_AS_NODE) crasherait au boot (NODE_MODULE_VERSION
# 127 vs 128, vu au boot-test du 2026-06-10).
rm -rf "$HOME/Library/Caches/electron-rebuild" 2>/dev/null || true
find node_modules/.pnpm -maxdepth 6 -path "*better-sqlite3-multiple-ciphers/build" -type d -prune -exec rm -rf {} + 2>/dev/null || true
find node_modules/.pnpm -maxdepth 6 -path "*keytar/build" -type d -prune -exec rm -rf {} + 2>/dev/null || true

# Gate ABI native : après la purge des build/ ci-dessus, recompile proprement
# better-sqlite3 pour l'Electron cible et VÉRIFIE qu'il charge sous
# ELECTRON_RUN_AS_NODE. Échec ici = build stoppé (jamais chez le client).
pnpm --filter @praxia/desktop rebuild:native
pnpm --filter @praxia/desktop verify:native-abi

pnpm --filter @praxia/desktop exec electron-builder --mac dmg zip --arm64 --publish never

version="$(node -p "require('./packages/desktop/package.json').version")"
dmg="packages/desktop/release/Praxia-${version}-arm64.dmg"
app="packages/desktop/release/mac-arm64/Praxia.app"

test -f "$dmg"
test -d "$app"
# Un build d'essai (marqueur `praxiaDevProfile`, PRAXIA_DEV_USER_DATA_DIR autorisé) n'est jamais publiable.
node scripts/release/assert-no-dev-profile.mjs "$app/Contents/Resources/app.asar"

# Vérifs d'un artefact RÉELLEMENT signé + notarisé + agrafé.
# 1. Signature stricte et récursive du bundle .app (doit dire « valid on disk »).
codesign --verify --deep --strict --verbose=2 "$app"
# 2. Gatekeeper : doit ACCEPTER via une notarisation Developer ID.
#    Sortie attendue : « accepted ... source=Notarized Developer ID ».
spctl -a -t exec -vv "$app"
# electron-builder notarise + agrafe le .app, mais PAS le .dmg lui-même. On notarise
# donc + agrafe le dmg distribué (sinon `stapler validate` échoue : ticket absent du
# conteneur). APPLE_* sont garantis présents (assert-macos-signing-env.sh en tête).
xcrun notarytool submit "$dmg" --apple-id "$APPLE_ID" --password "$APPLE_APP_SPECIFIC_PASSWORD" --team-id "$APPLE_TEAM_ID" --wait
xcrun stapler staple "$dmg"
# 3. Ticket de notarisation agrafé au DMG distribué.
xcrun stapler validate "$dmg"

# Artefacts d'auto-update (electron-updater) : le zip mac + son blockmap + le
# manifeste latest-mac.yml, générés par la cible `zip` ci-dessus. Le .app DANS le
# zip est le MÊME bundle signé+notarisé que celui vérifié plus haut (codesign/spctl
# sur "$app") — Squirrel.Mac vérifie la signature Developer ID au moment de la MAJ.
# On confirme juste leur présence (publish-mac-installer.sh les pousse au portail).
zip="packages/desktop/release/Praxia-${version}-arm64-mac.zip"
feed="packages/desktop/release/latest-mac.yml"
test -f "$zip" || { echo "zip d'auto-update manquant: $zip" >&2; exit 1; }
test -f "$feed" || { echo "latest-mac.yml manquant: $feed" >&2; exit 1; }
# macOS 14 minimum aussi dans le feed (electron-builder ne l'y écrit pas).
bash scripts/release/feed-minimum-system.sh set "$feed"
echo "Feed d'auto-update prêt: $feed + $zip (+ blockmap)"

echo "Signed + notarized DMG ready: $dmg"
echo "Démarrage du binaire signé : NE PAS l'ouvrir à la main (il ouvrirait le vrai profil)."
echo "La sonde de ship-mac.sh le lance sur un dossier jetable (probe_signed_app, lib-smoke.sh)."
echo "Les essais sur données se font sur le build local avec une copie (PRAXIA_DEV_USER_DATA_DIR)."
