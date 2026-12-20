#!/usr/bin/env bash
# PRÉPARE l'icône d'app (icns + png) depuis assets/brand-source/icon-1024.svg, dans un dossier de SORTIE.
# Ne touche JAMAIS assets/icon.icns ni assets/icon.png (ressources du build signé) : la copie est une décision
# séparée, depuis main, avant un ship (cf. docs/ops/release-macos-app.md).
# Usage : scripts/brand-icon.sh <dossier-de-sortie>
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
src="$here/assets/brand-source/icon-1024.svg"
out="${1:?dossier de sortie requis}"
mkdir -p "$out"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
# Rendu SVG → PNG 1024 par Quick Look (outil système macOS). LIMITE : Quick Look aplatit sur fond blanc (coins non
# transparents). Pour l'icns définitif, rendre icon-1024.svg avec un outil qui garde l'alpha (rsvg-convert, Chrome
# headless) puis reprendre la boucle sips/iconutil ci-dessous.
qlmanage -t -s 1024 -o "$work" "$src" >/dev/null
png="$work/$(basename "$src").png"
[ -f "$png" ] || { echo "rendu Quick Look absent" >&2; exit 1; }
cp "$png" "$out/icon.png"
set_dir="$work/icon.iconset"
mkdir -p "$set_dir"
for s in 16 32 128 256 512; do
  sips -z "$s" "$s" "$png" --out "$set_dir/icon_${s}x${s}.png" >/dev/null
  d=$((s * 2))
  sips -z "$d" "$d" "$png" --out "$set_dir/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$set_dir" -o "$out/icon.icns"
echo "OK : $out/icon.png et $out/icon.icns (rien n'a été remplacé dans assets/)"
