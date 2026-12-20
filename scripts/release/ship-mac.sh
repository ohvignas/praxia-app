#!/usr/bin/env bash
# Sort une nouvelle version de l'app macOS en UNE commande :
#   bump version → build signé+notarisé → publie (dmg + zip + feed d'auto-update).
# Les notes montrées aux utilisateurs viennent de la section ## [X.Y.Z] de CHANGELOG.md.
#
# Usage : scripts/release/ship-mac.sh X.Y.Z
#
# Pré-requis (machine de build, JAMAIS commités) :
#   - cert « Developer ID Application » (Team = $APPLE_TEAM_ID) dans le trousseau,
#   - secrets notarisation dans ~/.config/praxia/macos-signing.env
#     (APPLE_ID / APPLE_TEAM_ID / APPLE_APP_SPECIFIC_PASSWORD + PRAXIA_LEGAL_PACK_REPOSITORY).
#   Le trousseau peut demander Touch ID au moment de signer (à faire à la main).
set -euo pipefail

VERSION="${1:?usage: ship-mac.sh X.Y.Z (ex. 0.1.4)}"
case "$VERSION" in
  [0-9]*.[0-9]*.[0-9]*) ;;
  *) echo "Version invalide (attendu X.Y.Z) : $VERSION" >&2; exit 1 ;;
esac

# node@22 sur le PATH : les sous-scripts utilisent pnpm/node, et le shim nvm par
# défaut de la session est cassé. On force le node@22 de Homebrew s'il est là.
if [ -d /opt/homebrew/opt/node@22/bin ]; then
  export PATH="/opt/homebrew/opt/node@22/bin:$PATH"
fi

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd "$script_dir/../.." && pwd)"
cd "$repo_root"

# Guard : arbre git propre ET à jour avec origin/main (construit depuis un commit connu).
git fetch origin -q
if [ -n "$(git status --porcelain)" ]; then
  echo "Arbre git sale — committe/stash avant de release." >&2; exit 1
fi
if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ]; then
  echo "HEAD != origin/main — sync avant de release." >&2; exit 1
fi

pkg="packages/desktop/package.json"
changelog="CHANGELOG.md"
[ -f "$changelog" ] || { echo "CHANGELOG.md manquant à la racine" >&2; exit 1; }

# 1. Extraire les notes utilisateur de la section ## [X.Y.Z] du CHANGELOG.
notes="$(mktemp "${TMPDIR:-/tmp}/praxia-notes.XXXXXX.txt")"
trap 'rm -f "$notes"' EXIT
awk -v v="$VERSION" '
  $0 ~ ("^## \\[" v "\\]") { grab=1; next }
  grab && /^## / { exit }
  grab { print }
' "$changelog" | sed '/^[[:space:]]*$/d' > "$notes"
if [ ! -s "$notes" ]; then
  echo "✗ Aucune note pour $VERSION dans $changelog." >&2
  echo "  Ajoute d'abord une section, puis relance :" >&2
  echo "    ## [$VERSION] — $(date +%Y-%m-%d)" >&2
  echo "    - <amélioration en langage clair>" >&2
  exit 1
fi
echo "→ Notes de la $VERSION (publiées aux utilisateurs) :"
sed 's/^/   /' "$notes"
echo

# 2. Bumper la version dans package.json (édition ciblée, sans reformater le JSON).
python3 - "$pkg" "$VERSION" <<'PY'
import re, sys
path, version = sys.argv[1], sys.argv[2]
src = open(path, encoding="utf-8").read()
new, n = re.subn(r'("version"\s*:\s*")[0-9]+\.[0-9]+\.[0-9]+(")',
                 r'\g<1>' + version + r'\g<2>', src, count=1)
if n != 1:
    sys.exit("Impossible de localiser la ligne version dans " + path)
open(path, "w", encoding="utf-8").write(new)
PY
echo "→ $pkg bumpé à $VERSION"

# 3. Build signé + notarisé + agrafé (génère dmg + zip + blockmap + latest-mac.yml).
echo "→ Build signé (≈15-20 min ; le trousseau peut demander Touch ID)…"
scripts/release/build-mac-production.sh

# 3b. Sonde du binaire SIGNÉ, sans base de données (lib-smoke.sh, probe_signed_app) :
#     codesign + Gatekeeper sur le .app du build, du DMG et du zip d'auto-update, agrafe du DMG, puis lancement
#     dans un dossier jetable (env vidé, drapeau --praxia-probe-user-data : aucun service, ni Trousseau ni Touch ID),
#     fenêtre principale à l'écran ET trace probe-ready, fermeture SANS Touch ID ; refus de lancer un binaire qui ne
#     connaît pas le drapeau ; échec si le vrai dossier de données du Mac a bougé, ou sans preuve positive. Délai de
#     fenêtre 25 s, vie de l'app ≤ 37 s (avant la vérification de mise à jour, 40 s). Les contrôles fonctionnels sur
#     données se font AVANT, sur le build local avec une copie des données (PRAXIA_DEV_USER_DATA_DIR,
#     #607) : la publication demande de le confirmer (fail-closed, Entrée vide = refus).
# shellcheck source=scripts/release/lib-smoke.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib-smoke.sh"
APP_PATH="packages/desktop/release/mac-arm64/Praxia.app"
DMG_PATH="packages/desktop/release/Praxia-${VERSION}-arm64.dmg"
ZIP_PATH="packages/desktop/release/Praxia-${VERSION}-arm64-mac.zip"
if [ ! -d "$APP_PATH" ]; then
  echo "✗ .app introuvable après le build : $APP_PATH" >&2
  exit 1
fi
echo
echo "→ Sonde du binaire signé (sans base : aucune demande Touch ID à accepter)…"
if ! probe_signed_app "$APP_PATH" "$DMG_PATH" "$ZIP_PATH" 25; then
  echo "Sonde en échec — publication annulée." >&2
  exit 1
fi
echo
read -r -p "Les contrôles sur données ont été faits sur le build local (copie des données, #607) ? [y/N] " _smoke_ans
case "${_smoke_ans:-}" in
  y|Y|yes|oui) ;;
  *)
    echo "Contrôles sur données non confirmés — publication annulée." >&2
    exit 1
    ;;
esac
echo "→ Sonde passée et contrôles confirmés. Publication en cours…"
echo

# 4. Publier : dmg + zip + blockmap + latest-mac.yml + latest.json (avec les notes).
dmg="$DMG_PATH"
[ -f "$dmg" ] || { echo "✗ DMG attendu introuvable : $dmg" >&2; exit 1; }
# Le script de publication vit dans le dépôt privé du portail. Dans un clone public, on saute la publication
# seulement si on le demande (PRAXIA_SKIP_PUBLISH=1) ; sinon un fichier manquant est une erreur, jamais un saut.
publish_script="scripts/portal/publish-mac-installer.sh"
published=1
if [ -e "$publish_script" ]; then
  "$publish_script" "$dmg" "$notes"
elif [ "${PRAXIA_SKIP_PUBLISH:-}" != 1 ]; then
  echo "✗ $publish_script introuvable : publication impossible. Dépôt public : relancer avec PRAXIA_SKIP_PUBLISH=1." >&2
  exit 1
else
  published=0
  echo "ℹ $publish_script absent (dépôt public) : publication sautée."
  echo "  Le build signé est prêt : $dmg"
  echo "  Publie-le toi-même : dmg + zip + blockmap + latest-mac.yml + latest.json, sur ton propre serveur de mises à jour."
fi

echo
if [ "$published" = 1 ]; then
  echo "✅ $VERSION publiée. Les apps installées se mettront à jour automatiquement."
else
  echo "✅ $VERSION construite et signée, NON publiée (publication sautée, voir ci-dessus)."
fi

# Tag git local (ancre d'audit/rollback — ne pas pousser automatiquement), seulement après une publication.
tag="praxia-app-v${VERSION}"
if [ "$published" != 1 ]; then
  echo "  → Pas de tag : rien n'a été publié."
elif git tag -l "$tag" | grep -q .; then
  echo "  → Tag $tag existe déjà (publish déjà ancré)."
else
  git tag -a "$tag" -m "Praxia app v${VERSION}"
  echo "  → Tag local $tag créé."
fi
echo "  Pense à committer le bump $pkg + CHANGELOG et à pousser le tag :"
echo "    git push origin $tag"
