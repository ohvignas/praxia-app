#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd "$script_dir/../.." && pwd)"

cd "$repo_root"

if [ "$(uname -s)" != "Darwin" ]; then
  echo "Local macOS DMG builds require macOS" >&2
  exit 1
fi

if ! command -v hdiutil >/dev/null 2>&1; then
  echo "hdiutil is required to build the DMG" >&2
  exit 1
fi

if ! command -v SetFile >/dev/null 2>&1; then
  echo "SetFile is required to set the mounted volume icon" >&2
  exit 1
fi

app_version="$(node -p "require('./packages/desktop/package.json').version")"
desktop_dir="packages/desktop"
release_dir="$desktop_dir/release"
app_path="$release_dir/mac-arm64/Praxia.app"
dmg_name="Praxia-${app_version}-arm64.dmg"
final_dmg="$release_dir/$dmg_name"
rw_dmg="$release_dir/Praxia-${app_version}-arm64-rw.dmg"
stage_dir="$release_dir/dmg-stage"
mount_dir="$(mktemp -d "${TMPDIR:-/tmp}/praxia-dmg-mount.XXXXXX")"
mount_dir="$(cd "$mount_dir" && pwd -P)"

detach_mount() {
  for _ in 1 2 3 4 5; do
    hdiutil detach "$mount_dir" >/dev/null 2>&1 && return 0
    sleep 1
  done
  hdiutil detach -force "$mount_dir" >/dev/null 2>&1 || true
}

cleanup() {
  detach_mount
  rm -rf "$mount_dir" "$rw_dmg" "$stage_dir"
}
trap cleanup EXIT

# Build local : on n'arrête JAMAIS l'app réelle en silence (sa base peut être ouverte, une écriture en cours). Si une
# instance Praxia tourne (app, build d'essai, backend), arrêt du build avec un message : quittez-la d'abord.
refuse_if_praxia_running() {
  if pgrep -f 'Praxia(-essai)?\.app/Contents/|backend-bundle\.cjs' >/dev/null 2>&1; then
    echo "Praxia est ouverte (sa base peut être en cours d'écriture) : quittez-la (Cmd-Q) puis relancez le build." >&2
    echo "Rien n'a été arrêté ni modifié." >&2
    exit 1
  fi
}

available_kb="$(df -Pk "$desktop_dir" | awk 'NR==2 {print $4}')"
if [ "$available_kb" -lt 12582912 ]; then
  echo "At least 12 GB free disk is required to build the local DMG" >&2
  exit 1
fi

refuse_if_praxia_running

pnpm --filter @praxia/desktop fetch:ollama
# `...` = desktop + deps workspace (rebuild legal-knowledge/etc. avant le bundle,
# sinon un dist de dep périmé fige un schéma manifest obsolète dans app.asar).
pnpm --filter "@praxia/desktop..." build
pnpm --filter @praxia/desktop prepare:document-runtime
pnpm --filter @praxia/desktop prepare:mcp-cabinet
scripts/assert-no-packaged-env.sh packages/desktop/resources packages/desktop/dist-runtime

# Gate ABI native : recompile better-sqlite3 pour l'Electron cible et VÉRIFIE
# qu'il charge sous ELECTRON_RUN_AS_NODE. Échec ici = build stoppé (jamais chez le client).
pnpm --filter @praxia/desktop rebuild:native
pnpm --filter @praxia/desktop verify:native-abi

# `praxiaDevProfile` : autorise PRAXIA_DEV_USER_DATA_DIR (essai sur une COPIE des données) dans CE build non signé
# seulement ; build-mac-production.sh refuse un app.asar qui le porte.
# Identifiant d'app distinct (com.illith.praxia.essai) : LaunchServices ne confond pas le build d'essai
# (~/Applications/Praxia-essai.app) avec l'app publiée. Le dossier de données (nom de l'app, @praxia/desktop) et
# l'entrée du Trousseau ne dépendent pas de l'identifiant.
pnpm --filter @praxia/desktop exec electron-builder --mac dir --arm64 -c.appId=com.illith.praxia.essai -c.mac.identity=null -c.mac.hardenedRuntime=false -c.extraMetadata.praxiaDevProfile=true

test -d "$app_path"
codesign --verify --deep --strict --verbose=2 "$app_path"

rm -rf "$stage_dir" "$final_dmg" "$rw_dmg"
mkdir -p "$stage_dir"
ditto --rsrc --extattr "$app_path" "$stage_dir/Praxia.app"
ln -s /Applications "$stage_dir/Applications"
cp "$desktop_dir/assets/icon.icns" "$stage_dir/.VolumeIcon.icns"

hdiutil create -volname "Praxia" -fs HFS+ -srcfolder "$stage_dir" -ov -format UDRW "$rw_dmg"
hdiutil attach -readwrite -nobrowse -mountpoint "$mount_dir" "$rw_dmg" >/dev/null
cp "$desktop_dir/assets/icon.icns" "$mount_dir/.VolumeIcon.icns"
SetFile -a C "$mount_dir"
sync
detach_mount

hdiutil convert "$rw_dmg" -format UDZO -o "$final_dmg" -ov
hdiutil verify "$final_dmg"

if [ "${PRAXIA_COPY_TO_DESKTOP:-1}" = "1" ]; then
  # Jamais d'effacement : une copie précédente sur le Bureau est mise de côté (~/Praxia-mises-de-cote/<date>/).
  if [ -e "$HOME/Desktop/Praxia.app" ]; then
    # shellcheck source=../dev/lib/mise-de-cote.sh
    . "$(cd "$(dirname "${BASH_SOURCE[0]}")/../dev/lib" && pwd)/mise-de-cote.sh"
    desktop_dest="$(mdc_new_dest)"
    mdc_track_dest "$desktop_dest"
    mdc_check_movable "$desktop_dest" "$HOME/Desktop/Praxia.app"
    mdc_move "$desktop_dest" "$HOME/Desktop/Praxia.app" "app-Desktop-Praxia.app"
  fi
  ditto --rsrc --extattr "$app_path" "$HOME/Desktop/Praxia.app"
  cp "$final_dmg" "$HOME/Desktop/$dmg_name"
  echo "Desktop app ready: $HOME/Desktop/Praxia.app"
  echo "Desktop DMG ready: $HOME/Desktop/$dmg_name"
fi

echo "Local DMG ready: $final_dmg"
