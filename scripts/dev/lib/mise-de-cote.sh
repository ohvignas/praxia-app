# shellcheck shell=bash
# Mise de côté des données de Praxia avant une remise à zéro (relance-app-neuve.sh, praxia-fresh.sh).
#
# Rien n'est jamais effacé : le dossier de configuration (~/Library/Application Support/@praxia, avec desktop/praxia-master.key et praxia.salt) et le
# dataRoot (la base de travail, lu dans storage.json) sont DÉPLACÉS vers ~/Praxia-mises-de-cote/<date>/, sur le même
# volume (simple renommage : instantané, sans place disque en plus). Pour revenir en arrière : quitter Praxia, remettre
# les dossiers à leur place d'origine (affichée), relancer.
#
# Garde-fous :
#   - refus si l'entrée standard n'est pas un terminal ; l'utilisateur retape lui-même le chemin affiché, aucune
#     variable ni option ne remplace cette saisie ;
#   - dataRoot comparé par chemin réel : refus si c'est /, le dossier personnel (ou un de ses parents), un parent du
#     dossier de configuration, un point de montage, ou un dossier sans organisation Praxia (praxia.db ET
#     server/storage) ; avertissement s'il est dans un dossier synchronisé (iCloud) ;
#   - Praxia (app, build d'essai, backend, ou instance `electron .` de développement) doit être FERMÉE : après
#     l'arrêt, attente jusqu'à disparition des processus (20 s au plus), sinon arrêt sans rien déplacer ;
#   - refus si une source n'est pas sur le même volume que la destination (le déplacement deviendrait une copie),
#     ou si un dossier parent n'est pas modifiable ; tout est vérifié AVANT le premier déplacement ;
#   - interruption (Ctrl-C) ou échec en cours de route : l'état est affiché (ce qui est déjà de côté, et où).
#
# L'entrée du Trousseau « @praxia/desktop Safe Storage » n'est JAMAIS supprimée : sans elle, praxia-master.key des données
# mises de côté ne se déchiffre plus.

MDC_KEYCHAIN_SERVICE="@praxia/desktop Safe Storage"

# Racine du dépôt (checkout principal, qui contient aussi les worktrees .claude/worktrees/*), sinon le dossier
# au-dessus de scripts/ : l'Electron et l'Ollama de développement de CE dépôt seulement (un autre projet Electron
# ouvert ne doit ni être attendu ni bloquer).
mdc_repo_root() {
  local here common
  here="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." 2>/dev/null && pwd -P)"
  # Racine vide (cd en échec) : `git -C ""` lirait le dossier COURANT et le motif deviendrait ()/.*Electron.
  case "$here" in /?*) ;; *) return 1 ;; esac
  common="$(git -C "$here" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)" &&
    [ "$(basename "$common")" = ".git" ] && { dirname "$common"; return; }
  printf '%s\n' "$here"
}
# Chemin en expression régulière étendue littérale.
mdc_ere_escape() { printf '%s' "$1" | sed 's/[][\.*^$+?(){}|]/\\&/g'; }
# Racine commune + chaque worktree du dépôt, même ajouté ailleurs (`git worktree add /autre/chemin`), en ERE :
# (racine|worktree1|…). Hors git : la racine seule.
mdc_repo_roots_re() {
  local root wt alts
  root="$(mdc_repo_root)" || return 1
  case "$root" in /?*) ;; *) return 1 ;; esac
  alts="$(mdc_ere_escape "$root")"
  while IFS= read -r wt; do
    case "$wt" in "$root" | "$root"/*) continue ;; esac
    alts="$alts|$(mdc_ere_escape "$wt")"
  done < <(git -C "$root" worktree list --porcelain 2>/dev/null | sed -n 's/^worktree //p')
  printf '(%s)' "$alts"
}
MDC_REPO_RE="$(mdc_repo_roots_re)" || {
  echo "✗ racine du dépôt introuvable depuis l'emplacement de mise-de-cote.sh : arrêt." >&2
  echo "  Rien n'a été déplacé ni supprimé." >&2
  exit 1
}
MDC_DEV_ELECTRON_PATTERN="$MDC_REPO_RE/.*Electron\\.app/Contents/MacOS/Electron"
MDC_DEV_OLLAMA_PATTERN="$MDC_REPO_RE/.*resources/ollama/.*/ollama"
# Processus Praxia : app publiée ou build d'essai, backend, instance de développement (`electron .`) et son Ollama.
MDC_PRAXIA_PATTERN="Praxia(-essai)?\\.app/Contents/|backend-bundle\\.cjs|$MDC_DEV_ELECTRON_PATTERN|$MDC_DEV_OLLAMA_PATTERN"

mdc_die() {
  echo "✗ $*" >&2
  echo "  Rien n'a été déplacé ni supprimé." >&2
  # Refus avant tout déplacement : le dossier daté créé pour rien est retiré (rmdir : seulement s'il est vide).
  [ -n "${MDC_DEST:-}" ] && rmdir "$MDC_DEST" 2>/dev/null
  exit 1
}

# Chemin réel d'un dossier existant (liens résolus).
mdc_real() {
  (cd "$1" 2>/dev/null && pwd -P)
}

mdc_userdata_dir() {
  printf '%s\n' "$HOME/Library/Application Support/@praxia"
}

# dataRoot lu dans storage.json (vide s'il n'y a pas de storage.json). Arrêt si le fichier existe mais est illisible :
# on ne sait alors pas quelles données protéger.
mdc_read_dataroot() {
  local storage
  storage="$(mdc_userdata_dir)/desktop/storage.json"
  [ -e "$storage" ] || return 0
  python3 -I - "$storage" <<'PY' || mdc_die "storage.json illisible ($storage) : impossible de savoir où est la base"
import json, sys
root = json.load(open(sys.argv[1], encoding="utf-8")).get("dataRoot", "")
if not isinstance(root, str):
    sys.exit(1)
print(root)
PY
}

# Vérifie un dataRoot lu dans storage.json et affiche son chemin réel. Arrêt si ce n'est pas un dossier Praxia sûr.
mdc_check_dataroot() {
  local raw="$1" rp home dev pdev
  case "$raw" in
    /*) ;;
    *) mdc_die "dataRoot de storage.json n'est pas un chemin absolu : $raw" ;;
  esac
  rp="$(mdc_real "$raw")" || mdc_die "dataRoot introuvable : $raw"
  home="$(mdc_real "$HOME")" || mdc_die "dossier personnel introuvable : $HOME"
  [ "$rp" != "/" ] || mdc_die "dataRoot = / : refus"
  case "$home/" in
    "$rp"/*) mdc_die "dataRoot ($rp) est le dossier personnel ou l'un de ses parents : refus" ;;
  esac
  case "$home/Library/Application Support/@praxia/" in
    "$rp"/*) mdc_die "dataRoot ($rp) contient le dossier de configuration de Praxia (Library…) : refus" ;;
  esac
  dev="$(stat -f %d "$rp")"
  pdev="$(stat -f %d "$(dirname "$rp")")"
  [ "$dev" = "$pdev" ] || mdc_die "dataRoot ($rp) est un point de montage (disque entier) : refus"
  if [ ! -f "$rp/praxia.db" ] || [ ! -d "$rp/server/storage" ]; then
    mdc_die "dataRoot ($rp) ne ressemble pas à un dossier Praxia (praxia.db ET server/storage attendus) : refus"
  fi
  case "$rp/" in
    */Library/Mobile\ Documents/*|*/Library/CloudStorage/*)
      echo "⚠ dataRoot dans un dossier synchronisé ($rp) : le déplacer le retire aussi du nuage." >&2 ;;
    "$home"/Desktop/*|"$home"/Documents/*)
      echo "⚠ dataRoot dans Bureau ou Documents ($rp) : si ces dossiers sont synchronisés avec iCloud, le déplacer le retire aussi du nuage." >&2 ;;
  esac
  printf '%s\n' "$rp"
}

# Taille lisible d'un chemin.
mdc_size() {
  du -sh "$1" 2>/dev/null | cut -f1
}

# Demande à l'utilisateur de retaper `expected` ; arrêt si stdin n'est pas un terminal ou si la saisie diffère.
mdc_confirm() {
  local expected="$1" line
  [ -t 0 ] || mdc_die "confirmation impossible : l'entrée n'est pas un terminal (lancez ce script vous-même, dans un terminal)"
  echo
  echo "Pour confirmer, retapez exactement ce chemin puis Entrée :"
  echo "  $expected"
  printf '> '
  IFS= read -r line || mdc_die "confirmation interrompue"
  [ "$line" = "$expected" ] || mdc_die "saisie différente du chemin affiché"
}

# Arrête Praxia puis ATTEND que plus aucun processus Praxia ne tourne (la fermeture attend l'arrêt d'Ollama) ;
# au-delà de MDC_STOP_TIMEOUT secondes (20), arrêt sans rien déplacer. Une instance de développement
# (`electron .`) n'est pas tuée (le motif viserait d'autres apps Electron) : il faut la fermer soi-même.
mdc_stop_praxia() {
  local waited=0 timeout="${MDC_STOP_TIMEOUT:-20}"
  pkill -f 'Praxia(-essai)?\.app/Contents/MacOS/Praxia'      2>/dev/null || true
  pkill -f 'Praxia(-essai)?\.app/Contents/Resources/ollama'  2>/dev/null || true
  pkill -f 'backend-bundle\.cjs'                              2>/dev/null || true
  pkill -f "$MDC_DEV_OLLAMA_PATTERN"                          2>/dev/null || true
  while pgrep -f "$MDC_PRAXIA_PATTERN" >/dev/null 2>&1; do
    if [ "$waited" -ge "$timeout" ]; then
      mdc_die "Praxia tourne encore après ${timeout} s (app, backend ou instance electron . de développement) : fermez-la puis relancez"
    fi
    sleep 1
    waited=$((waited + 1))
  done
}

# Dossier de mise de côté horodaté (créé), affiché sur stdout.
mdc_new_dest() {
  local dest
  dest="$HOME/Praxia-mises-de-cote/$(date +%Y%m%d-%H%M%S)"
  [ ! -e "$dest" ] || mdc_die "$dest existe déjà : relancez dans une seconde"
  mkdir -p "$HOME/Praxia-mises-de-cote" || mdc_die "impossible de créer $HOME/Praxia-mises-de-cote"
  mkdir "$dest" || mdc_die "impossible de créer $dest"
  chmod 700 "$HOME/Praxia-mises-de-cote" "$dest" 2>/dev/null || true
  mdc_real "$dest"
}

# Contrôle, AVANT tout déplacement, que chaque source est sur le volume de `dest`, hors de `dest`, et que son dossier
# parent est modifiable (sinon le déplacement échouerait au milieu de la série).
mdc_check_movable() { # <dest> <source>...
  local dest="$1" src ddev rs
  shift
  ddev="$(stat -f %d "$dest")"
  [ -w "$dest" ] || mdc_die "$dest n'est pas modifiable : refus"
  local other
  for src in "$@"; do
    for other in "$@"; do
      [ "$other" = "$src" ] && continue
      case "$src/" in "$other"/*) mdc_die "$src se trouve dans $other (déjà déplacé avec lui) : refus" ;; esac
    done
  done
  for src in "$@"; do
    [ -w "$(dirname "$src")" ] || mdc_die "$(dirname "$src") n'est pas modifiable (impossible d'en retirer $src) : refus"
    rs="$(mdc_real "$src")" || rs="$src"
    case "$dest/" in
      "$rs"/*) mdc_die "$dest se trouve dans $rs : refus" ;;
    esac
    [ "$(stat -f %d "$src")" = "$ddev" ] ||
      mdc_die "$src n'est pas sur le même volume que $dest (le déplacer reviendrait à le copier) : refus"
  done
}

# État affiché si la série est interrompue (Ctrl-C) ou échoue : ce qui est déjà de côté, et où le remettre.
mdc_report_state() {
  [ -n "${MDC_DEST:-}" ] || return 0
  echo "  État : ce qui a déjà été mis de côté est dans $MDC_DEST (chaque fichier .origine donne l'emplacement d'origine) ;" >&2
  echo "  le reste n'a pas bougé. Voir docs/ops/release-macos-app.md, « Remettre en place une mise de côté »." >&2
}

# À appeler une fois `dest` créé : Ctrl-C ou arrêt affiche l'état au lieu de laisser l'utilisateur deviner.
mdc_track_dest() { # <dest>
  MDC_DEST="$1"
  trap 'echo "✗ interrompu" >&2; mdc_report_state; exit 130' INT TERM
}

# Déplace `src` dans `dest` sous le nom `label`, vérifie, affiche chemin et taille.
mdc_move() { # <dest> <source> <label>
  local dest="$1" src="$2" label="$3" size
  size="$(mdc_size "$src")"
  # .origine d'abord : une interruption juste après le mv laisse quand même l'emplacement d'origine noté.
  printf '%s\n' "$src" > "$dest/$label.origine" || { echo "✗ écriture de $dest/$label.origine impossible" >&2; mdc_report_state; exit 1; }
  if ! mv "$src" "$dest/$label"; then
    rm -f "$dest/$label.origine" # rien n'a bougé : pas d'emplacement à rappeler
    echo "✗ déplacement de $src impossible" >&2
    mdc_report_state
    exit 1
  fi
  if [ -e "$src" ] || [ ! -e "$dest/$label" ]; then
    echo "✗ déplacement de $src non vérifié" >&2
    mdc_report_state
    exit 1
  fi
  echo "    mis de côté : $src → $dest/$label ($size)"
}
