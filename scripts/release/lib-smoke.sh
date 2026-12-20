#!/usr/bin/env bash
# Bibliothèque de smoke-test pour ship-mac.sh.
# Source ce fichier (. lib-smoke.sh) — ne pas l'exécuter directement.
#
# Fonctions exportées :
#   wait_for_backend_health <url> <timeout_secondes>
#     Tente un GET HTTP toutes les 2s jusqu'à HTTP 200 ou expiration du timeout.
#     Renvoie 0 si 200 obtenu dans le délai, 1 sinon.

# Évite la double-inclusion.
if [ -n "${_LIB_SMOKE_LOADED:-}" ]; then return 0; fi
_LIB_SMOKE_LOADED=1

# wait_for_backend_health <url> <timeout_s>
#   Boucle de poll curl avec borne de temps stricte.
#   Chaque tentative a un timeout curl de 2s ; intervalle entre tentatives = 2s.
wait_for_backend_health() {
  local url="${1:?wait_for_backend_health: url requis}"
  local timeout_s="${2:?wait_for_backend_health: timeout_s requis}"
  local deadline=$(( $(date +%s) + timeout_s ))

  while [ "$(date +%s)" -lt "$deadline" ]; do
    if curl -fsS -m 2 "$url" >/dev/null 2>&1; then
      return 0
    fi
    # Ne dort que si la prochaine tentative rentre encore dans le délai.
    if [ $(( $(date +%s) + 2 )) -lt "$deadline" ]; then
      sleep 2
    else
      sleep 1
    fi
  done
  return 1
}

# ── Sonde du binaire signé, SANS base de données (ship-mac.sh) ────────────────
#
# probe_signed_app <Praxia.app> <Praxia.dmg> <Praxia-mac.zip> [délai_fenêtre_s ≤ 25]
#   1. codesign --verify --deep --strict et spctl -a -t exec (Gatekeeper) sur le .app du build, sur celui du DMG
#      (monté en lecture seule) et sur celui du zip d'auto-update (extrait) : on vérifie ce qui est livré ;
#      stapler validate sur le DMG. Sortie de l'outil montrée en cas d'échec.
#   0. GARDE avant tout : le binaire n'est lancé que si son app.asar contient le jeton du drapeau de sonde
#      (`praxia-probe-user-data/v1`, electron/probe-mode.ts). Sans lui, l'app ignorerait le drapeau et ouvrirait le
#      VRAI profil : refus, avec « le mettre de côté d'abord » si ce profil existe ;
#   2. refus si une app Praxia tourne déjà ;
#   3. lance le binaire dans un dossier jetable (chemins réels, sans lien) : `env -i HOME=<tmp> CFFIXED_USER_HOME=<tmp>
#      PATH=/usr/bin:/bin TMPDIR=<tmp>/tmp` (aucune variable héritée, donc aucun secret dans le journal) et
#      `--praxia-probe-user-data=<tmp>/tmp/user-data` (dossier VIDE ; l'app n'accepte qu'un dossier sous le dossier
#      temporaire fixé par le système, hors du vrai profil et de son dataRoot ; main.ts déplace userData avant tout,
#      utilise le Trousseau factice et ne démarre aucun service) et `--praxia-probe-nonce=<32 hex aléatoires>` ;
#      attend la fenêtre PRINCIPALE de ce processus (≥ 1000×650 : une boîte d'erreur ne compte pas) ET la trace
#      probe-ready, puis le ferme sans Touch ID ;
#   4. témoin : échec si l'un des vrais profils (`@praxia/desktop`, `Praxia`, `com.illith.praxia`, `Electron` sous
#      Application Support), la racine désignée par le storage.json de chacun (lu en JSON par plutil, en lecture seule ;
#      illisible, dataRoot relatif ou non textuel : refus avant lancement) ou le vrai cache de mise à jour a été modifié
#      pendant la sonde. Trousseau : l'empreinte des ATTRIBUTS des éléments « … Safe Storage » (`security
#      find-generic-password` sans -g ni -w : aucun secret lu, rien d'affiché) ne voit qu'une CRÉATION ou une
#      MODIFICATION, jamais une lecture : quand l'élément existe déjà, elle ne conclut rien (c'est dit). Ce qui empêche
#      la lecture, c'est la garde safeStorage de l'app (safe-storage-guard.ts) ; la preuve, un compte macOS de test
#      (docs/TO-TEST-ON-REBUILD.md). Empreinte impossible (Trousseau verrouillé…) : refus avant lancement ;
#   5. preuve POSITIVE : « Local State » créé dans le dossier de sonde, trace probe-ready exacte (jeton fixe, jeton de
#      CETTE exécution, `mock-keychain=1` : le drapeau a été posé, sans prouver que Chromium l'honore), aucun
#      storage.json ; journal sans
#      render-process-gone, child-process-gone ni Uncaught. Le dossier jetable est retiré à la sortie, même sur Ctrl-C
#      (piège posé dès sa création).
#   Délai de fenêtre ≤ 25 s ; chaque comptage des fenêtres est borné par le temps restant (1 s au moins), puis 1 s
#   d'attente et l'arrêt (≤ 9 s) : l'app vit 37 s au plus (contrôlé), avant la vérification de mise à jour de l'app
#   (40 s, main.ts) ; en mode sonde elle est de toute façon coupée.
#   Tourne en sous-shell : ses pièges ne remplacent pas ceux de l'appelant. Renvoie 0 si tout passe, 1 sinon.
# Commandes remplaçables pour les tests : SMOKE_CODESIGN, SMOKE_SPCTL, SMOKE_STAPLER, SMOKE_HDIUTIL, SMOKE_DITTO,
# SMOKE_WINDOW_COUNT, SMOKE_PGREP, SMOKE_SECURITY, SMOKE_PLUTIL ; dossiers réels surveillés : SMOKE_REAL_APP_SUPPORT
# (dossier qui contient les profils), SMOKE_REAL_UPDATER_CACHE.

# Noms possibles du vrai profil sous Application Support (electron/probe-mode.ts, REAL_PROFILE_NAMES).
SMOKE_REAL_PROFILE_NAMES=("@praxia/desktop" "Praxia" "com.illith.praxia" "Electron")
# Processus d'une app Praxia, quel que soit le nom du bundle (Praxia.app, Praxia-essai.app…), assistants compris.
SMOKE_APP_PROCESS_PATTERN='/Contents/MacOS/Praxia( |$)'

# dataRoot du storage.json <fichier>, lu comme du JSON (plutil), sans rien écrire. Sortie : le chemin, ou rien s'il
# n'y en a pas (fichier absent, clé absente ou null). Code 1 (refus fermé) : illisible, mal formé, dataRoot non
# textuel ou relatif.
_probe_data_root() {
  local file="$1" plutil="${SMOKE_PLUTIL:-/usr/bin/plutil}" type root
  [ -e "$file" ] || return 0
  "$plutil" -p "$file" >/dev/null 2>&1 || { echo "storage.json illisible ou mal formé ($file)" >&2; return 1; }
  type="$("$plutil" -type dataRoot "$file" 2>/dev/null)" || return 0
  case "$type" in
    "(any)") return 0 ;;
    string) ;;
    *) echo "storage.json : dataRoot inattendu ($type, $file)" >&2; return 1 ;;
  esac
  root="$("$plutil" -extract dataRoot raw -o - "$file" 2>/dev/null)" || { echo "storage.json : dataRoot illisible ($file)" >&2; return 1; }
  case "$root" in /*) printf '%s\n' "$root" ;; *) echo "storage.json : dataRoot relatif ($file)" >&2; return 1 ;; esac
}

# Nombre de fenêtres PRINCIPALES à l'écran (couche 0, au moins 1000×650) du processus <pid>, via CGWindowList
# (JXA). Aucune permission d'accessibilité ni d'enregistrement d'écran : pid, couche et taille seulement, jamais le
# contenu. osascript est borné à [borne_s] (10 s par défaut) ; son erreur part sur stderr avec un code non nul.
smoke_window_count() {
  local out
  if ! out="$(perl -e 'alarm shift; exec @ARGV' "${2:-10}" osascript -l JavaScript - "$1" 2>&1 <<'JXA'
ObjC.import("CoreGraphics");
function run(argv) {
  const pid = Number(argv[0]);
  const list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, 0))) || [];
  return String(list.filter((w) => w.kCGWindowOwnerPID === pid && w.kCGWindowLayer === 0
    && w.kCGWindowBounds && w.kCGWindowBounds.Width >= 1000 && w.kCGWindowBounds.Height >= 650).length);
}
JXA
)"; then
    echo "osascript en échec ou au-delà de ${2:-10} s : $out" >&2
    return 1
  fi
  echo "$out"
}

_probe_fail() { echo "  ✗ sonde : $*" >&2; return 1; }

# Jeton du drapeau de sonde (electron/probe-mode.ts, PROBE_FLAG_TOKEN), cherché dans app.asar avant tout lancement.
SMOKE_PROBE_TOKEN="praxia-probe-user-data/v1"

# Masque les valeurs qui ressemblent à des secrets (le nom de la variable reste lisible).
_probe_redact() {
  perl -pe 's/\b([A-Za-z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSPHRASE|CREDENTIAL)[A-Za-z0-9_]*["\x27]?\s*[=:]\s*)\S+/${1}[REDACTED]/gi;
            s/\b(Bearer|Basic)\s+\S+/$1 [REDACTED]/gi; s/\b(sk|rk|pk)_(live|test)_\w+/${1}_${2}_[REDACTED]/g'
}

_probe_show_log() { echo "--- journal de l'app (fin, valeurs sensibles masquées) ---" >&2; tail -40 "$1" 2>/dev/null | _probe_redact >&2; }

# Lance <commande…> ; en cas d'échec, montre sa sortie et renvoie 1.
_probe_run() {
  local label="$1" out; shift
  if ! out="$("$@" 2>&1)"; then
    printf '%s\n' "$out" | sed 's/^/    | /' >&2
    _probe_fail "$label"
    return 1
  fi
}

# Signature + Gatekeeper d'un .app (<où> : libellé).
_probe_verify_app() {
  local app="$1" where="$2"
  # shellcheck disable=SC2086 # SMOKE_STAPLER par défaut = « xcrun stapler » : deux mots voulus (même règle ici).
  _probe_run "codesign --verify --deep --strict a échoué ($where)" \
    ${SMOKE_CODESIGN:-codesign} --verify --deep --strict --verbose=2 "$app" || return 1
  # shellcheck disable=SC2086
  _probe_run "Gatekeeper refuse l'app ($where, spctl -a -t exec)" ${SMOKE_SPCTL:-spctl} -a -t exec -vv "$app" || return 1
  echo "  ✓ signature et Gatekeeper ($where)"
}

# Empreinte (sha-256) des ATTRIBUTS des éléments « Safe Storage » de Praxia dans le Trousseau de session : nom du
# service Electron (`@praxia/desktop Safe Storage`) et variante `Praxia Safe Storage`. `find-generic-password` SANS
# -g ni -w : attributs seuls (dates de création et de modification comprises), aucun secret lu, aucune invite d'accès
# à la donnée ; la sortie n'est jamais affichée (nom de compte). Borné à 10 s (un Trousseau verrouillé pourrait
# demander son déverrouillage). Absent (code 44) : « absent ». Autre échec : code non nul.
_probe_keychain_print() {
  local svc out rc all=""
  for svc in "@praxia/desktop Safe Storage" "Praxia Safe Storage"; do
    # shellcheck disable=SC2086 # SMOKE_SECURITY : commande remplaçable par les tests.
    out="$(perl -e 'alarm 10; exec @ARGV' ${SMOKE_SECURITY:-/usr/bin/security} find-generic-password -s "$svc" 2>/dev/null)"
    rc=$?
    case "$rc" in
      0) all="$all$svc:$(printf '%s' "$out" | shasum -a 256 | cut -d' ' -f1);" ;;
      44) all="$all$svc:absent;" ;;
      *) return 1 ;;
    esac
  done
  printf '%s\n' "$all"
}

# Arrête <pid> (TERM, puis KILL après 4 s), puis les processus lancés depuis le bundle <app> (TERM, KILL après 5 s).
_probe_stop() {
  local pid="$1" app="$2"
  if [ -n "$pid" ]; then
    kill -TERM "$pid" 2>/dev/null || true
    for _ in 1 2 3 4; do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
    kill -KILL "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
  pkill -TERM -f "$app/Contents/" 2>/dev/null || true
  for _ in 1 2 3 4 5; do pgrep -f "$app/Contents/" >/dev/null 2>&1 || return 0; sleep 1; done
  pkill -KILL -f "$app/Contents/" 2>/dev/null || true
  return 0
}

probe_signed_app() (
  app="${1:?probe_signed_app: .app requis}" dmg="${2:?probe_signed_app: .dmg requis}" zip="${3:?probe_signed_app: .zip requis}"
  window_timeout="${4:-25}"
  app_support="${SMOKE_REAL_APP_SUPPORT:-$HOME/Library/Application Support}"
  real_present=""
  for name in "${SMOKE_REAL_PROFILE_NAMES[@]}"; do
    [ -d "$app_support/$name" ] && { real_present="$app_support/$name"; break; }
  done
  real_cache="${SMOKE_REAL_UPDATER_CACHE:-$HOME/Library/Caches/@praxia/desktop-updater}"
  bin="$app/Contents/MacOS/Praxia"
  case "$window_timeout" in ''|*[!0-9]*) _probe_fail "délai invalide : $window_timeout"; exit 1 ;; esac
  if [ "$window_timeout" -gt 25 ]; then
    _probe_fail "délai ${window_timeout} s > 25 s : avec l'arrêt, l'app vivrait plus de 37 s (vérification de mise à jour de l'app à 40 s)"
    exit 1
  fi
  [ -x "$bin" ] || { _probe_fail "binaire introuvable : $bin"; exit 1; }
  [ -f "$dmg" ] || { _probe_fail "DMG introuvable : $dmg"; exit 1; }
  [ -f "$zip" ] || { _probe_fail "zip introuvable : $zip"; exit 1; }

  # GARDE avant tout lancement : un binaire qui ne connaît pas le drapeau de sonde l'ignorerait et ouvrirait le vrai
  # profil (Touch ID, migration de la vraie base). Jeton cherché dans app.asar, comme le jeton de consentement.
  if ! LC_ALL=C grep -qaF "$SMOKE_PROBE_TOKEN" "$app/Contents/Resources/app.asar" 2>/dev/null; then
    if [ -n "$real_present" ]; then
      _probe_fail "binaire sans drapeau de sonde ($SMOKE_PROBE_TOKEN absent de app.asar) et vrai profil présent ($real_present) : le mettre de côté d'abord ; rien n'est lancé"
    else
      _probe_fail "binaire sans drapeau de sonde ($SMOKE_PROBE_TOKEN absent de app.asar) : isolation du vrai profil non garantie, rien n'est lancé"
    fi
    exit 1
  fi

  # Dossier jetable de la sonde, chemin réel (macOS : /tmp et /var sont des liens ; l'app exige un chemin sans lien).
  pid="" mnt="" D=""
  D="$(mktemp -d "${TMPDIR:-/tmp}/praxia-probe.XXXXXX")" || exit 1
  # Piège posé dès la création, avant la résolution du chemin réel (si `cd` échoue, le dossier est quand même retiré).
  trap '[ -n "$mnt" ] && ${SMOKE_HDIUTIL:-hdiutil} detach "$mnt" -force >/dev/null 2>&1; _probe_stop "$pid" "$app"; [ -z "$D" ] || rm -rf "${D:?}"' EXIT
  trap 'exit 130' INT TERM
  real_d="$(cd "$D" && pwd -P)" || exit 1
  D="$real_d"

  _probe_verify_app "$app" "build" || exit 1
  # shellcheck disable=SC2086 # « xcrun stapler » : deux mots voulus.
  _probe_run "ticket de notarisation absent du DMG (stapler validate)" ${SMOKE_STAPLER:-xcrun stapler} validate "$dmg" || exit 1
  echo "  ✓ ticket de notarisation agrafé (stapler)"

  mnt="$D/dmg"
  _probe_run "montage du DMG impossible" "${SMOKE_HDIUTIL:-hdiutil}" attach -nobrowse -readonly -noautoopen -mountpoint "$mnt" "$dmg" || exit 1
  [ -d "$mnt/Praxia.app" ] || { _probe_fail "le DMG ne contient pas Praxia.app"; exit 1; }
  _probe_verify_app "$mnt/Praxia.app" "app du DMG" || exit 1
  ${SMOKE_HDIUTIL:-hdiutil} detach "$mnt" >/dev/null 2>&1 || ${SMOKE_HDIUTIL:-hdiutil} detach "$mnt" -force >/dev/null 2>&1
  mnt=""
  _probe_run "extraction du zip impossible" "${SMOKE_DITTO:-ditto}" -x -k "$zip" "$D/zip" || exit 1
  [ -d "$D/zip/Praxia.app" ] || { _probe_fail "le zip ne contient pas Praxia.app"; exit 1; }
  _probe_verify_app "$D/zip/Praxia.app" "app du zip d'auto-update" || exit 1
  rm -rf "${D:?}/zip"

  if ${SMOKE_PGREP:-pgrep} -f "$SMOKE_APP_PROCESS_PATTERN" >/dev/null 2>&1; then
    _probe_fail "une app Praxia tourne déjà (Praxia.app, Praxia-essai.app…) : la quitter avant la sonde"
    exit 1
  fi

  # Dossiers réels surveillés, établis AVANT le lancement : chaque vrai profil, la racine désignée par son
  # storage.json (JSON lu par plutil, lecture seule ; inexploitable ⇒ rien n'est lancé), le cache de mise à jour.
  watched=("$real_cache")
  for name in "${SMOKE_REAL_PROFILE_NAMES[@]}"; do
    profile="$app_support/$name"
    watched+=("$profile")
    if ! root="$(_probe_data_root "$profile/storage.json" 2>"$D/storage.err")"; then
      sed 's/^/    | /' "$D/storage.err" >&2
      _probe_fail "storage.json du vrai profil inexploitable : impossible de savoir quelles données surveiller ; rien n'est lancé"
      exit 1
    fi
    [ -z "$root" ] || watched+=("$root")
  done

  # Empreinte du Trousseau de session AVANT le lancement : impossible ⇒ rien n'est lancé.
  if ! keychain_before="$(_probe_keychain_print)"; then
    _probe_fail "Trousseau : empreinte des éléments Safe Storage impossible (verrouillé ? invite ?) : rien n'est lancé"
    exit 1
  fi

  home="$D/home" probe_dir="$D/home/tmp/user-data"
  mkdir -p "$probe_dir" || exit 1
  log="$D/app.log"
  # Jeton de CETTE exécution, recopié par l'app dans probe-ready : une trace ancienne ou écrite par un autre ne compte pas.
  nonce="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
  case "$nonce" in *[!0-9a-f]*|'') _probe_fail "jeton aléatoire impossible"; exit 1 ;; esac
  [ "${#nonce}" -eq 32 ] || { _probe_fail "jeton aléatoire impossible"; exit 1; }
  touch "$D/marker"
  sleep 1 # horodatages distincts : toute écriture réelle pendant la sonde sera plus récente que le témoin
  started="$(date +%s)"
  env -i HOME="$home" CFFIXED_USER_HOME="$home" PATH=/usr/bin:/bin TMPDIR="$home/tmp/" \
    "$bin" --praxia-probe-user-data="$probe_dir" --praxia-probe-nonce="$nonce" >"$log" 2>&1 &
  pid=$!
  deadline=$(( started + window_timeout ))
  count=0
  while [ "$(date +%s)" -lt "$deadline" ]; do
    if ! kill -0 "$pid" 2>/dev/null; then
      _probe_show_log "$log"
      _probe_fail "l'app s'est arrêtée avant d'ouvrir sa fenêtre"
      exit 1
    fi
    # Borné par le temps restant (1 s au moins) : la vie de l'app ne dépasse pas l'échéance de plus d'1 s ici.
    bound=$(( deadline - $(date +%s) ))
    [ "$bound" -ge 1 ] || bound=1
    [ "$bound" -le 10 ] || bound=10
    count="$(${SMOKE_WINDOW_COUNT:-smoke_window_count} "$pid" "$bound" 2>"$D/windows.err")" || count=0
    case "$count" in ''|*[!0-9]*) count=0 ;; esac
    [ "$count" -gt 0 ] && [ -f "$probe_dir/probe-ready" ] && break
    sleep 1
  done
  _probe_stop "$pid" "$app"
  pid=""
  lifetime=$(( $(date +%s) - started ))

  for dir in "${watched[@]}"; do
    [ -n "$dir" ] || continue
    [ -d "$dir" ] || continue
    found="$(find "$dir" -newer "$D/marker" -print 2>/dev/null | head -3)"
    if [ -n "$found" ]; then
      printf '%s\n' "$found" | sed 's/^/    | /' >&2
      _probe_fail "le vrai dossier de données a été modifié pendant la sonde ($dir)"
      exit 1
    fi
  done
  if ! keychain_after="$(_probe_keychain_print)"; then
    _probe_fail "Trousseau : empreinte des éléments Safe Storage impossible après la sonde"
    exit 1
  fi
  if [ "$keychain_after" != "$keychain_before" ]; then
    _probe_fail "Trousseau : un élément Safe Storage a été créé ou modifié pendant la sonde (Trousseau factice inactif ?)"
    exit 1
  fi
  # Ce que l'empreinte permet de dire, et rien de plus : elle ne voit jamais une lecture.
  case "${keychain_before//:absent;/}" in
    *:*) keychain_note="  ! Trousseau : un élément Safe Storage existait déjà ; l'empreinte ne conclut rien quand l'élément existe déjà (une lecture ne la change pas) : seule la vérification sur un compte de test le prouve" ;;
    *) keychain_note="  ✓ Trousseau : aucun élément Safe Storage avant ni après (aucune création) ; une lecture, elle, ne se voit pas ici" ;;
  esac

  if [ "$count" -le 0 ]; then
    _probe_show_log "$log"
    if [ -s "$D/windows.err" ]; then sed 's/^/    | /' "$D/windows.err" | tail -5 >&2; fi
    _probe_fail "aucune fenêtre principale de l'app à l'écran en ${window_timeout} s"
    exit 1
  fi
  if [ ! -f "$probe_dir/Local State" ]; then
    _probe_show_log "$log"
    _probe_fail "preuve d'isolation absente : « Local State » non créé dans le dossier de sonde (drapeau non pris en compte ?)"
    exit 1
  fi
  if [ ! -f "$probe_dir/probe-ready" ]; then
    _probe_show_log "$log"
    _probe_fail "preuve absente : trace probe-ready non écrite en ${window_timeout} s (le vrai écran n'a pas été chargé)"
    exit 1
  fi
  if [ "$(cat "$probe_dir/probe-ready")" != "$(printf '%s\nnonce=%s\nmock-keychain=1' "$SMOKE_PROBE_TOKEN" "$nonce")" ]; then
    _probe_show_log "$log"
    _probe_fail "preuve invalide : probe-ready sans le jeton de cette exécution ou sans « mock-keychain=1 » (drapeau du Trousseau factice non posé)"
    exit 1
  fi
  if [ -e "$probe_dir/storage.json" ]; then
    _probe_fail "preuve contraire : storage.json créé dans le dossier de sonde (un stockage a été configuré)"
    exit 1
  fi
  if grep -qE 'render-process-gone|child-process-gone|Uncaught' "$log"; then
    _probe_show_log "$log"
    _probe_fail "journal : processus de rendu ou enfant perdu, ou exception non rattrapée"
    exit 1
  fi
  if [ "$lifetime" -gt 37 ]; then
    _probe_fail "l'app a vécu ${lifetime} s (37 s au plus : vérification de mise à jour à 40 s)"
    exit 1
  fi
  echo "  ✓ fenêtre principale ouverte puis app fermée, dans un dossier jetable (vrais profils, dataRoot et cache non modifiés)"
  echo "$keychain_note"
  echo "  ✓ preuve positive : profil créé dans le dossier de sonde, vrai écran chargé (probe-ready), aucun stockage, ${lifetime} s"
  exit 0
)
