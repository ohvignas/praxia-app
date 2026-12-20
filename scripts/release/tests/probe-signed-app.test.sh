#!/usr/bin/env bash
# shellcheck disable=SC2016 # bash -c / perl -e : expansion voulue dans le processus enfant.
# Tests de probe_signed_app (scripts/release/lib-smoke.sh) : faux bundle, faux codesign/spctl/stapler/hdiutil/ditto,
# fenêtres simulées. Aucune vraie app lancée, aucune base touchée ; le « vrai » dossier de données et le cache de mise
# à jour sont des dossiers du bac à sable (SMOKE_REAL_APP_SUPPORT, SMOKE_REAL_UPDATER_CACHE).
set -uo pipefail

LIB="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/lib-smoke.sh"
# Sans `set -e`, un mktemp en échec laisserait ce chemin vide : `pkill -KILL -f "$S/"` viserait tous les processus.
S="$(mktemp -d "${TMPDIR:-/tmp}/probe-test.XXXXXX")" || S=""
[[ -d "$S" ]] || { echo "dossier temporaire impossible à créer (TMPDIR absent, disque plein ?) : arrêt" >&2; exit 2; }
# Défaut A5 (2026-11-25) : `pkill -f` ne voit rien dans un bac à sable, et des faux `helper` survivaient. Chaque faux
# processus inscrit donc son numéro dans "$S/pids" ; à la fin, chacun est tué s'il vit encore ET si sa ligne de
# commande contient "$S/" (jamais un numéro réattribué à un autre processus).
fake_alive() { local p="$1" cmd; cmd="$(ps -o command= -p "$p" 2>/dev/null)" || return 1; case "$cmd" in *"$S/"*) return 0 ;; esac; return 1; }
kill_fakes() {
  local p
  [ -f "$S/pids" ] || return 0
  while read -r p; do case "$p" in ''|*[!0-9]*) continue ;; esac; fake_alive "$p" && kill -KILL "$p" 2>/dev/null; done < "$S/pids"
  return 0
}
trap 'kill_fakes; pkill -KILL -f "$S/" 2>/dev/null; rm -rf "$S"' EXIT
PASS=0 FAIL=0
ok() { PASS=$((PASS + 1)); echo "ok   $1"; }
ko() { FAIL=$((FAIL + 1)); echo "FAIL $1"; }

APP="$S/Praxia.app"; DMG="$S/Praxia.dmg"; ZIP="$S/Praxia-mac.zip"
APPSUP="$S/real-home/Library/Application Support"
REAL="$APPSUP/@praxia/desktop"
REAL_CACHE="$S/real-home/Library/Caches/@praxia/desktop-updater"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Frameworks" "$APP/Contents/Resources" "$S/bin" "$REAL" "$REAL_CACHE"
# app.asar qui annonce le drapeau de sonde (jeton de electron/probe-mode.ts), comme un binaire construit depuis main.
asar_with_token() { printf 'entete\0...praxia-probe-user-data/v1...\0fin' > "$APP/Contents/Resources/app.asar"; }
asar_with_token
# Comportement d'une app qui connaît la sonde : dans le dossier donné par --praxia-probe-user-data, Chromium crée
# « Local State », puis main.ts écrit la trace probe-ready (jeton fixe, jeton de l'exécution reçu par
# --praxia-probe-nonce, Trousseau factice actif) une fois le vrai écran chargé.
PROBE_ARGS='d="" n=""; for a; do case "$a" in --praxia-probe-user-data=*) d="${a#*=}" ;; --praxia-probe-nonce=*) n="${a#*=}" ;; esac; done;'
PROBE_OK="$PROBE_ARGS"' [ -n "$d" ] && { touch "$d/Local State"; printf "praxia-probe-user-data/v1\nnonce=%s\nmock-keychain=1\n" "$n" > "$d/probe-ready"; };'

: > "$DMG"; : > "$ZIP"
# Chaque faux processus porte une alarme de 45 s (SIGALRM, posée par perl puis gardée à travers exec ; TERM ignoré
# n'y change rien, et aucun processus de surveillance ne risque de viser un numéro réattribué) : un test coupé net
# (Ctrl-C répété, session arrêtée) ne laisse aucun faux « Praxia » en vie, que les gardes « une app Praxia tourne »
# verraient. Le garde porte le numéro du processus (exec le conserve) : un enfant lancé par le faux « Praxia »
# (helper) hérite de la variable mais pas de l'alarme, et pose donc la sienne (avant : il la sautait et survivait).
WATCHDOG='[ "${_FAKE_ALARM:-}" = "$$" ] || _FAKE_ALARM=$$ exec perl -e "alarm ${_FAKE_ALARM_S:-45}; exec @ARGV" "$0" "$@"'
# Après l'alarme (même numéro à travers exec) : inscription pour kill_fakes.
WATCHDOG="$WATCHDOG
echo \$\$ >> \"$S/pids\""
app_body() { printf '#!/usr/bin/env bash\n%s\n%s\n' "$WATCHDOG" "$1" > "$APP/Contents/MacOS/Praxia"; chmod +x "$APP/Contents/MacOS/Praxia"; }
tool() { printf '#!/usr/bin/env bash\necho "%s $*" >> "%s/tools.log"\nexit %s\n' "$1" "$S" "$2" > "$S/bin/$1"; chmod +x "$S/bin/$1"; }
tool codesign 0; tool spctl 0; tool stapler 0; tool pgrep-none 1; tool pgrep-running 0
# Processus auxiliaire DANS le bundle qui ignore TERM (comme un assistant Electron ou le backend récalcitrant).
printf '#!/usr/bin/env bash\n%s\ntrap "" TERM\nwhile :; do sleep 0.2; done\n' "$WATCHDOG" > "$APP/Contents/Frameworks/helper"
chmod +x "$APP/Contents/Frameworks/helper"
# Faux hdiutil : `attach … -mountpoint M` crée M/Praxia.app (sauf FAKE_DMG_EMPTY) ; `detach M` le retire.
cat > "$S/bin/hdiutil" <<EOF
#!/usr/bin/env bash
echo "hdiutil \$*" >> "$S/tools.log"
p=""
case "\$1" in
  attach) for a; do if [ "\$p" = -mountpoint ]; then mkdir -p "\$a"; [ -n "\${FAKE_DMG_EMPTY:-}" ] || mkdir -p "\$a/Praxia.app"; fi; p="\$a"; done ;;
  detach) rm -rf "\$2" ;;
esac
EOF
# Faux ditto : `-x -k zip dest` crée dest/Praxia.app.
cat > "$S/bin/ditto" <<EOF
#!/usr/bin/env bash
echo "ditto \$*" >> "$S/tools.log"
mkdir -p "\${@: -1}/Praxia.app"
EOF
# Fenêtre principale « ouverte » dès que le faux binaire a écrit son fichier témoin.
cat > "$S/bin/windows" <<EOF
#!/usr/bin/env bash
[ -e "$S/window-open" ] && echo 1 || echo 0
EOF
# Faux `security` : attributs d'un faux élément du Trousseau ($S/keychain, absent ⇒ code 44 comme le vrai) ;
# $S/keychain-fail ⇒ échec (Trousseau verrouillé, invite refusée). Les arguments sont notés pour vérifier qu'aucun
# secret n'est demandé (-g, -w).
cat > "$S/bin/security" <<EOF
#!/usr/bin/env bash
echo "security \$*" >> "$S/security.log"
[ -e "$S/keychain-fail" ] && exit 51
[ -e "$S/keychain" ] || exit 44
cat "$S/keychain"
EOF
chmod +x "$S/bin/hdiutil" "$S/bin/ditto" "$S/bin/windows" "$S/bin/security"

# Lance la sonde dans un bash neuf (comme ship-mac.sh), avec une variable secrète dans l'environnement hérité.
probe_env=(env SMOKE_CODESIGN="$S/bin/codesign" SMOKE_SPCTL="$S/bin/spctl" SMOKE_STAPLER="$S/bin/stapler"
  SMOKE_HDIUTIL="$S/bin/hdiutil" SMOKE_DITTO="$S/bin/ditto" SMOKE_WINDOW_COUNT="$S/bin/windows" SMOKE_SECURITY="$S/bin/security"
  SMOKE_REAL_APP_SUPPORT="$APPSUP" SMOKE_REAL_UPDATER_CACHE="$REAL_CACHE" SECRET_INHERITED="ne-doit-pas-passer")
probe() {
  : > "$S/tools.log"
  OUT="$("${probe_env[@]}" SMOKE_PGREP="${PGREP:-$S/bin/pgrep-none}" FAKE_DMG_EMPTY="${FAKE_DMG_EMPTY:-}" \
    bash -c '. "$1"; probe_signed_app "$2" "$3" "$4" "$5"' _ "$LIB" "$APP" "$DMG" "$ZIP" "${WAIT:-5}" 2>&1)"
  CODE=$?
}
gone() { ! pgrep -f "$APP/Contents/" >/dev/null; }

# 1. Cas sain : signature (bundle, DMG, zip), agrafe, fenêtre, puis app arrêtée.
rm -f "$S/window-open" "$S/terminated"
app_body "$PROBE_OK trap 'touch $S/terminated; exit 0' TERM; touch $S/window-open; while :; do sleep 0.2; done"
probe
sleep 0.5
if [[ $CODE -eq 0 ]] && grep -q 'fenêtre principale ouverte puis app fermée' <<<"$OUT" && [ -e "$S/terminated" ]; then
  ok "cas sain : signature, Gatekeeper, agrafe, fenêtre, puis app arrêtée"; else ko "cas sain ($CODE) $OUT"; fi
if [[ "$(grep -c '^codesign --verify' "$S/tools.log")" -eq 3 && "$(grep -c '^spctl ' "$S/tools.log")" -eq 3 ]] \
  && grep -q '^hdiutil attach .*-readonly' "$S/tools.log" && grep -q '^hdiutil detach' "$S/tools.log" && grep -q '^ditto -x -k' "$S/tools.log"; then
  ok "le .app du DMG et celui du zip livrés sont vérifiés aussi, DMG démonté"; else ko "contenu livré : $(cat "$S/tools.log")"; fi

# 2. Isolement : drapeau de sonde sur un dossier VIDE sous le TMPDIR donné à l'app, HOME et CFFIXED_USER_HOME
#    temporaires, environnement vidé, dossier retiré en sortie. Plus de --user-data-dir (non garanti par Electron).
rm -f "$S/window-open"
app_body "printf '%s\n' \"\$@\" > $S/args; env > $S/env; for a; do case \"\$a\" in --praxia-probe-user-data=*) ls -A \"\${a#*=}\" | wc -l | tr -d ' ' > $S/entries ;; esac; done; $PROBE_OK touch $S/window-open; trap 'exit 0' TERM; while :; do sleep 0.2; done"
probe
iso_home="$(sed -n 's/^HOME=//p' "$S/env")"
iso_tmp="$(sed -n 's/^TMPDIR=//p' "$S/env")"
if [[ $CODE -eq 0 && -n "$iso_home" && "$iso_home" != "$HOME" ]] && grep -qx -- "--praxia-probe-user-data=${iso_tmp%/}/user-data" "$S/args" \
  && [[ "$(cat "$S/entries")" == 0 ]] && ! grep -q -- '--user-data-dir' "$S/args"; then
  ok "lancé avec --praxia-probe-user-data sur un dossier vide du TMPDIR jetable"; else ko "isolement ($CODE) args=$(cat "$S/args") tmp=$iso_tmp $OUT"; fi
if grep -qx "CFFIXED_USER_HOME=$iso_home" "$S/env" && [[ "$iso_home" == "$(cd "$iso_home" 2>/dev/null && pwd -P || echo "$iso_home")" ]]; then
  ok "CFFIXED_USER_HOME = HOME jetable"; else ko "CFFIXED_USER_HOME absent : $(cat "$S/env")"; fi
if ! grep -q 'SECRET_INHERITED\|SMOKE_' "$S/env" && grep -qx 'PATH=/usr/bin:/bin' "$S/env" \
  && ! cut -d= -f1 "$S/env" | grep -vxE 'HOME|CFFIXED_USER_HOME|PATH|TMPDIR|PWD|OLDPWD|SHLVL|_|_FAKE_ALARM' >/dev/null; then
  ok "environnement vidé (aucune variable héritée)"; else ko "environnement hérité : $(cat "$S/env")"; fi
if [ -n "$iso_home" ] && [ ! -e "$iso_home" ]; then ok "dossier temporaire retiré"; else ko "dossier temporaire resté : $iso_home"; fi

# 3. Écriture dans le VRAI dossier de données (ou le cache de mise à jour) pendant la sonde : échec.
for target in "$REAL" "$REAL_CACHE"; do
  rm -f "$S/window-open"
  app_body "$PROBE_OK touch '$target/Local State'; touch $S/window-open; trap 'exit 0' TERM; while :; do sleep 0.2; done"
  probe
  if [[ $CODE -ne 0 ]] && grep -q 'vrai dossier' <<<"$OUT"; then ok "écriture dans $(basename "$target") détectée : échec"; else ko "écriture réelle ($CODE) $OUT"; fi
  rm -f "$target/Local State"
done

# 4. Ctrl-C (INT au groupe de processus) pendant la sonde : app arrêtée, dossier temporaire retiré.
rm -f "$S/window-open" "$S/env"
app_body "env > $S/env; while :; do sleep 0.2; done"
"${probe_env[@]}" SMOKE_PGREP="$S/bin/pgrep-none" perl -e '$SIG{INT}="DEFAULT"; setpgrp(0,0); exec @ARGV' \
  bash -c '. "$1"; probe_signed_app "$2" "$3" "$4" 25' _ "$LIB" "$APP" "$DMG" "$ZIP" >/dev/null 2>&1 & bg=$!
for _ in $(seq 1 50); do [ -s "$S/env" ] && break; sleep 0.1; done
kill -INT -- "-$bg" 2>/dev/null
for _ in $(seq 1 150); do kill -0 "$bg" 2>/dev/null || break; sleep 0.1; done
iso_home="$(sed -n 's/^HOME=//p' "$S/env" 2>/dev/null)"
if gone && [ -n "$iso_home" ] && [ ! -e "$iso_home" ] && ! kill -0 "$bg" 2>/dev/null; then
  ok "Ctrl-C : app arrêtée et dossier temporaire retiré"; else ko "Ctrl-C : home=$iso_home"; fi
pkill -KILL -f "$APP/Contents/" 2>/dev/null

# 5. Chaque contrôle de signature en échec arrête la sonde AVANT tout lancement, sortie de l'outil montrée.
for t in codesign spctl stapler; do
  rm -f "$S/window-open"
  printf '#!/usr/bin/env bash\necho "sortie-de-%s"\nexit 1\n' "$t" > "$S/bin/$t"; chmod +x "$S/bin/$t"
  probe; tool "$t" 0
  if [[ $CODE -ne 0 ]] && [ ! -e "$S/window-open" ] && grep -q "sortie-de-$t" <<<"$OUT"; then
    ok "$t en échec : refus, app non lancée, sortie gardée"; else ko "$t ($CODE) $OUT"; fi
done

# 6. DMG sans app : refus avant lancement.
rm -f "$S/window-open"; FAKE_DMG_EMPTY=1 probe
if [[ $CODE -ne 0 ]] && grep -q 'DMG' <<<"$OUT" && [ ! -e "$S/window-open" ]; then ok "DMG sans Praxia.app : refus"; else ko "DMG vide ($CODE) $OUT"; fi

# 7. Une app Praxia tourne déjà : refus, rien lancé.
rm -f "$S/window-open"; PGREP="$S/bin/pgrep-running" probe
if [[ $CODE -ne 0 ]] && grep -q 'tourne déjà' <<<"$OUT" && [ ! -e "$S/window-open" ]; then
  ok "refus si une app Praxia tourne déjà"; else ko "app déjà lancée ($CODE) $OUT"; fi

# 8. L'app s'arrête avant d'ouvrir sa fenêtre : échec, journal montré, valeurs secrètes masquées.
app_body "echo 'erreur de démarrage simulée' >&2; echo 'PRAXIA_LICENSE_KEY=abc123secret' >&2; echo 'Authorization: Bearer abcdefghijklmnop' >&2; exit 3"
probe
if [[ $CODE -ne 0 ]] && grep -q "arrêtée avant d'ouvrir" <<<"$OUT" && grep -q 'erreur de démarrage simulée' <<<"$OUT"; then
  ok "crash au démarrage détecté, journal affiché"; else ko "crash ($CODE) $OUT"; fi
if ! grep -q 'abc123secret\|abcdefghijklmnop' <<<"$OUT" && grep -q 'PRAXIA_LICENSE_KEY=' <<<"$OUT"; then
  ok "journal : valeurs secrètes masquées, noms gardés"; else ko "secret affiché : $OUT"; fi

# 9. Aucune fenêtre principale dans le délai (une boîte d'erreur ne compte pas) : échec, app quand même arrêtée.
rm -f "$S/window-open" "$S/terminated"
app_body "trap 'touch $S/terminated; exit 0' TERM; while :; do sleep 0.2; done"
WAIT=2 probe
sleep 0.5
if [[ $CODE -ne 0 ]] && grep -q 'aucune fenêtre principale' <<<"$OUT" && [ -e "$S/terminated" ]; then
  ok "aucune fenêtre : échec et app arrêtée"; else ko "sans fenêtre ($CODE) $OUT"; fi

# 10. App qui ignore TERM, et un processus du bundle qui l'ignore aussi : tués (KILL) après le délai de grâce.
rm -f "$S/window-open"
app_body "$PROBE_OK trap '' TERM; '$APP/Contents/Frameworks/helper' & touch $S/window-open; while :; do sleep 0.2; done"
probe
sleep 0.5
if [[ $CODE -eq 0 ]] && gone; then ok "app et processus du bundle récalcitrants tués"; else ko "récalcitrants ($CODE) $(pgrep -lf "$APP/Contents/")"; fi
pkill -KILL -f "$APP/Contents/" 2>/dev/null

# 11. Délai de fenêtre au-delà de 25 s refusé : avec 1 s de comptage, 1 s d'attente et l'arrêt (4 s + 5 s), la vie de l'app reste ≤ 37 s, avant
#     la vérification de mise à jour de l'app (40 s).
for w in 26 60; do
  WAIT=$w probe
  if [[ $CODE -ne 0 ]] && grep -q 'mise à jour' <<<"$OUT"; then ok "délai de $w s refusé (vie de l'app ≤ 37 s)"; else ko "délai $w ($CODE) $OUT"; fi
done

# 12. Bundle, DMG ou zip absents.
absent() { OUT="$(bash -c '. "$1"; probe_signed_app "$2" "$3" "$4"' _ "$LIB" "$@" 2>&1)"; CODE=$?; }
absent "$S/absent.app" "$DMG" "$ZIP"
if [[ $CODE -ne 0 ]] && grep -q 'binaire introuvable' <<<"$OUT"; then ok "bundle absent refusé"; else ko "bundle absent"; fi
absent "$APP" "$S/absent.dmg" "$ZIP"
if [[ $CODE -ne 0 ]] && grep -q 'DMG introuvable' <<<"$OUT"; then ok "DMG absent refusé"; else ko "DMG absent"; fi
absent "$APP" "$DMG" "$S/absent.zip"
if [[ $CODE -ne 0 ]] && grep -q 'zip introuvable' <<<"$OUT"; then ok "zip absent refusé"; else ko "zip absent"; fi

# 13. La sonde tourne en sous-shell : le piège EXIT de l'appelant (ship-mac.sh) est conservé.
OUT="$(bash -c 'trap "echo piege-appelant" EXIT; . "$1"; probe_signed_app "$2" "$3" "$4" >/dev/null 2>&1; true' _ "$LIB" "$S/absent.app" "$DMG" "$ZIP")"
if grep -q 'piege-appelant' <<<"$OUT"; then ok "piège EXIT de ship-mac.sh conservé"; else ko "piège de l'appelant écrasé"; fi

# --- Relecture adverse du 2026-11-24 : isolation par drapeau dédié, preuve positive, garde avant lancement ---

# 14. Garde : un binaire dont app.asar ne contient pas le jeton du drapeau de sonde n'est JAMAIS lancé. Avec un vrai
#     profil présent, le message dit de le mettre de côté d'abord.
printf 'sans jeton' > "$APP/Contents/Resources/app.asar"
for real_present in 1 0; do
  rm -f "$S/window-open"
  app_body "$PROBE_OK touch $S/window-open; trap 'exit 0' TERM; while :; do sleep 0.2; done"
  if [[ $real_present == 1 ]]; then mkdir -p "$REAL"; else rm -rf "$REAL"; fi
  probe
  if [[ $CODE -ne 0 ]] && [ ! -e "$S/window-open" ] && grep -q 'drapeau de sonde' <<<"$OUT" \
    && { [[ $real_present == 0 ]] || grep -q 'mettre de côté' <<<"$OUT"; }; then
    ok "binaire sans drapeau de sonde jamais lancé (vrai profil présent : $real_present)"; else ko "garde jeton ($real_present, $CODE) $OUT"; fi
done
mkdir -p "$REAL"; asar_with_token

# 15. Preuve positive exigée : fenêtre sans trace probe-ready, sans « Local State », ou avec un storage.json créé.
for variant in sans-trace sans-local-state storage-json; do
  rm -f "$S/window-open"
  case $variant in
    sans-trace) body='d=""; for a; do case "$a" in --praxia-probe-user-data=*) d="${a#*=}" ;; esac; done; touch "$d/Local State";' ;;
    sans-local-state) body="$PROBE_ARGS"' printf "praxia-probe-user-data/v1\nnonce=%s\nmock-keychain=1\n" "$n" > "$d/probe-ready";' ;;
    storage-json) body="$PROBE_OK"' for a; do case "$a" in --praxia-probe-user-data=*) echo "{}" > "${a#*=}/storage.json" ;; esac; done;' ;;
  esac
  app_body "$body touch $S/window-open; trap 'exit 0' TERM; while :; do sleep 0.2; done"
  WAIT=3 probe
  if [[ $CODE -ne 0 ]] && grep -q 'preuve' <<<"$OUT"; then ok "preuve positive : $variant ⇒ échec"; else ko "preuve $variant ($CODE) $OUT"; fi
done

# 16. Journal : un processus de rendu ou enfant perdu, ou une exception non rattrapée ⇒ échec.
for line in "render-process-gone reason=crashed" "child-process-gone type=Utility" "Uncaught TypeError: x is undefined"; do
  rm -f "$S/window-open"
  app_body "$PROBE_OK echo '$line' >&2; touch $S/window-open; trap 'exit 0' TERM; while :; do sleep 0.2; done"
  probe
  if [[ $CODE -ne 0 ]] && grep -q 'journal' <<<"$OUT"; then ok "journal « ${line%% *} » ⇒ échec"; else ko "journal '$line' ($CODE) $OUT"; fi
done

# 17. Témoin étendu : la racine des données désignée par le vrai storage.json (lu en lecture seule) est surveillée.
# dataRoot lu par /usr/bin/plutil (lib-smoke.sh, _probe_data_root), propre à macOS : sauté sous Linux en le disant
# (sans plutil, la sonde refuse avant lancement et ce cas ne peut pas être construit).
if [[ "$(uname -s)" != Darwin ]]; then
  echo "SKIPPED 17. racine du vrai storage.json : plutil (macOS) requis, système $(uname -s)"
else
ROOT="$S/real-root"; mkdir -p "$ROOT"
printf '{\n  "version": 1,\n  "dataRoot": "%s",\n  "dbPath": "%s/praxia.db"\n}\n' "$ROOT" "$ROOT" > "$REAL/storage.json"
touch -t 202601010000 "$REAL/storage.json" "$REAL"
rm -f "$S/window-open"
app_body "$PROBE_OK touch '$ROOT/praxia.db'; touch $S/window-open; trap 'exit 0' TERM; while :; do sleep 0.2; done"
probe
if [[ $CODE -ne 0 ]] && grep -q 'vrai dossier' <<<"$OUT" && grep -q "$ROOT" <<<"$OUT"; then ok "écriture dans la racine du vrai storage.json détectée"; else ko "racine du vrai storage.json ($CODE) $OUT"; fi
rm -f "$REAL/storage.json"; rm -rf "$ROOT"
fi

# 18. ship-mac.sh : aucune ouverture de l'app sur le vrai profil, aucune consigne Touch ID à valider, sonde à ≤ 25 s.
SHIP="$(dirname "$LIB")/ship-mac.sh"
if ! grep -nE '^[^#]*\bopen[[:space:]]' "$SHIP" | grep -v 'open(path' >/dev/null && ! grep -qiE 'valide[zr].*touch ?id' "$SHIP" \
  && grep -qE 'probe_signed_app "\$APP_PATH" "\$DMG_PATH" "\$ZIP_PATH" 25' "$SHIP"; then
  ok "ship-mac.sh : ni open de l'app, ni Touch ID à valider, sonde à 25 s"; else ko "ship-mac.sh : $(grep -nE 'open |Touch|probe_signed_app' "$SHIP")"; fi

# --- Relecture du 2026-11-25 : jeton par exécution, Trousseau factice prouvé, empreinte du Trousseau, durée ---

# 19. Jeton par exécution : --praxia-probe-nonce=<32 hex>, différent à chaque lancement.
nonces=()
for _ in 1 2; do
  rm -f "$S/window-open"
  app_body "printf '%s\n' \"\$@\" > $S/args; $PROBE_OK touch $S/window-open; trap 'exit 0' TERM; while :; do sleep 0.2; done"
  probe
  nonces+=("$(sed -n 's/^--praxia-probe-nonce=//p' "$S/args")")
done
if [[ $CODE -eq 0 && "${nonces[0]}" =~ ^[0-9a-f]{32}$ && "${nonces[1]}" =~ ^[0-9a-f]{32}$ && "${nonces[0]}" != "${nonces[1]}" ]]; then
  ok "jeton --praxia-probe-nonce aléatoire, différent à chaque exécution"; else ko "jeton ($CODE) ${nonces[*]} $OUT"; fi

# 20. probe-ready : mauvais jeton, Trousseau factice absent (mock-keychain=0) ou ancien format ⇒ échec.
for variant in mauvais-jeton mock-keychain-0 ancien-format; do
  rm -f "$S/window-open"
  case $variant in
    mauvais-jeton) ready='printf "praxia-probe-user-data/v1\nnonce=%s\nmock-keychain=1\n" "00000000000000000000000000000000"' ;;
    mock-keychain-0) ready='printf "praxia-probe-user-data/v1\nnonce=%s\nmock-keychain=0\n" "$n"' ;;
    ancien-format) ready='echo praxia-probe-user-data/v1' ;;
  esac
  app_body "$PROBE_ARGS"' touch "$d/Local State"; '"$ready"' > "$d/probe-ready"; '"touch $S/window-open; trap 'exit 0' TERM; while :; do sleep 0.2; done"
  WAIT=3 probe
  if [[ $CODE -ne 0 ]] && grep -q 'preuve' <<<"$OUT"; then ok "probe-ready $variant ⇒ échec"; else ko "probe-ready $variant ($CODE) $OUT"; fi
done

# 21. Trousseau de session : empreinte des ATTRIBUTS (jamais le secret) des éléments Safe Storage avant/après ;
#     élément créé ou modifié pendant la sonde ⇒ échec ; aucune valeur n'est affichée.
rm -f "$S/keychain" "$S/security.log"
for change in creation modification; do
  rm -f "$S/window-open"
  if [[ $change == modification ]]; then printf 'svce="@praxia/desktop Safe Storage"\nmdat="20260101"\nacct="compte-secret-a-ne-pas-afficher"\n' > "$S/keychain"; fi
  app_body "$PROBE_OK printf 'svce=x\nmdat=\"maintenant\"\n' > $S/keychain; touch $S/window-open; trap 'exit 0' TERM; while :; do sleep 0.2; done"
  probe
  if [[ $CODE -ne 0 ]] && grep -q 'Trousseau' <<<"$OUT" && ! grep -q 'compte-secret' <<<"$OUT"; then
    ok "Trousseau modifié pendant la sonde ($change) ⇒ échec, rien d'affiché"; else ko "Trousseau $change ($CODE) $OUT"; fi
  rm -f "$S/keychain"
done
if [ -s "$S/security.log" ] && ! grep -qE -- ' -[gw]( |$)| -d( |$)' "$S/security.log" && grep -q 'find-generic-password' "$S/security.log"; then
  ok "empreinte du Trousseau : find-generic-password sans -g/-w (aucun secret lu)"; else ko "appels security : $(cat "$S/security.log" 2>/dev/null)"; fi

# 22. Empreinte impossible (Trousseau verrouillé, invite) : refus AVANT tout lancement.
rm -f "$S/window-open"; touch "$S/keychain-fail"
app_body "$PROBE_OK touch $S/window-open; trap 'exit 0' TERM; while :; do sleep 0.2; done"
probe
rm -f "$S/keychain-fail"
if [[ $CODE -ne 0 ]] && grep -q 'Trousseau' <<<"$OUT" && [ ! -e "$S/window-open" ]; then
  ok "empreinte du Trousseau impossible : refus, app non lancée"; else ko "Trousseau illisible ($CODE) $OUT"; fi

# 23. Durée : le comptage des fenêtres est borné par le temps restant (plus 10 s fixes après l'échéance), la vie
#     annoncée et contrôlée est de 37 s au plus, avant la vérification de mise à jour (40 s).
rm -f "$S/window-open"
cat > "$S/bin/windows-args" <<EOF
#!/usr/bin/env bash
echo "\$*" >> "$S/windows-args.log"
echo 0
EOF
chmod +x "$S/bin/windows-args"; rm -f "$S/windows-args.log"
app_body "trap 'exit 0' TERM; while :; do sleep 0.2; done"
OUT="$("${probe_env[@]}" SMOKE_WINDOW_COUNT="$S/bin/windows-args" SMOKE_PGREP="$S/bin/pgrep-none" \
  bash -c '. "$1"; probe_signed_app "$2" "$3" "$4" 3' _ "$LIB" "$APP" "$DMG" "$ZIP" 2>&1)"
bounds="$(awk '{print $2}' "$S/windows-args.log" 2>/dev/null | sort -n | tail -1)"
if [[ -n "$bounds" && "$bounds" -le 3 ]] && grep -q '37 s' "$LIB" && ! grep -q '35 s ou plus\|35 s au plus' "$LIB"; then
  ok "comptage des fenêtres borné par le temps restant ($bounds s au plus), vie annoncée 37 s"; else ko "durée : bornes=$bounds $(cat "$S/windows-args.log" 2>/dev/null)"; fi

# 24. Alarme des faux processus : un enfant du faux « Praxia » (variable du garde héritée) pose sa propre alarme
#     et meurt seul, même s'il ignore TERM et que personne ne le tue (Ctrl-C répété, pkill indisponible).
env _FAKE_ALARM=1 _FAKE_ALARM_S=2 "$APP/Contents/Frameworks/helper" & hp=$!
for _ in $(seq 1 50); do kill -0 "$hp" 2>/dev/null || break; sleep 0.1; done
if ! kill -0 "$hp" 2>/dev/null; then ok "faux processus enfant tué par sa propre alarme"; else ko "helper encore vivant après 5 s"; kill -KILL "$hp" 2>/dev/null; fi
wait "$hp" 2>/dev/null

# 25. Piège de nettoyage posé avant `cd "$D" && pwd -P` : le dossier jetable ne reste jamais.
if awk '/D="\$\(mktemp -d/{m=NR} /trap .*rm -rf "\$\{D:\?\}"/{t=NR} /cd "\$D" && pwd -P/{c=NR} END{exit !(m && t && c && m<t && t<c)}' "$LIB"; then
  ok "piège de nettoyage posé avant la résolution du chemin du dossier jetable"; else ko "ordre mktemp / trap / pwd -P"; fi

# --- Relecture du 2026-11-25 (bis) : témoin sur TOUS les noms de profil, dataRoot lu par plutil, pgrep réel,
#     Trousseau : l'empreinte ne conclut rien si l'élément existe déjà ---

# 27. Témoin : chaque nom de profil (Praxia, com.illith.praxia, Electron) est surveillé, pas seulement @praxia/desktop.
for name in "Praxia" "com.illith.praxia" "Electron"; do
  mkdir -p "$APPSUP/$name"; touch -t 202601010000 "$APPSUP/$name"
  rm -f "$S/window-open"
  app_body "$PROBE_OK touch '$APPSUP/$name/Local State'; touch $S/window-open; trap 'exit 0' TERM; while :; do sleep 0.2; done"
  probe
  if [[ $CODE -ne 0 ]] && grep -q 'vrai dossier' <<<"$OUT" && grep -qF "$APPSUP/$name" <<<"$OUT"; then
    ok "écriture dans le profil « $name » détectée"; else ko "profil $name ($CODE) $OUT"; fi
  rm -rf "${APPSUP:?}/$name"
done

# 28. dataRoot lu comme du JSON (plutil), pas par sed : échappements « \/ », valeur sur la ligne suivante, profil
#     autre que @praxia/desktop. plutil propre à macOS : sauté sous Linux en le disant (comme 17 et 29).
if [[ "$(uname -s)" != Darwin ]]; then
  echo "SKIPPED 28. dataRoot lu comme du JSON : plutil (macOS) requis, système $(uname -s)"
else
ROOT="$S/real-root2"; mkdir -p "$ROOT" "$APPSUP/Praxia"
esc="$(printf '%s' "$ROOT" | sed 's|/|\\/|g')"
printf '{\n  "version": 1,\n  "dataRoot":\n    "%s"\n}\n' "$esc" > "$APPSUP/Praxia/storage.json"
touch -t 202601010000 "$APPSUP/Praxia/storage.json" "$APPSUP/Praxia"
rm -f "$S/window-open"
app_body "$PROBE_OK touch '$ROOT/praxia.db'; touch $S/window-open; trap 'exit 0' TERM; while :; do sleep 0.2; done"
probe
if [[ $CODE -ne 0 ]] && grep -q 'vrai dossier' <<<"$OUT" && grep -qF "$ROOT" <<<"$OUT"; then
  ok "dataRoot échappé (JSON) d'un autre nom de profil surveillé"; else ko "dataRoot JSON ($CODE) $OUT"; fi
rm -rf "${APPSUP:?}/Praxia" "$ROOT"
fi

# 29. storage.json d'un vrai profil illisible (JSON invalide) ou dataRoot relatif : refus AVANT tout lancement.
# Lu par /usr/bin/plutil, propre à macOS : sous Linux (vérificateur) ces cas se sautent en le disant.
if [[ "$(uname -s)" != Darwin ]]; then
  echo "SKIPPED 29. storage.json inexploitable : plutil (macOS) requis, système $(uname -s)"
else
for bad in '{"dataRoot": ' '{"dataRoot": "relatif/x"}' '{"dataRoot": 5}'; do
  mkdir -p "$REAL"; printf '%s' "$bad" > "$REAL/storage.json"
  rm -f "$S/window-open"
  app_body "$PROBE_OK touch $S/window-open; trap 'exit 0' TERM; while :; do sleep 0.2; done"
  probe
  if [[ $CODE -ne 0 ]] && grep -q 'storage.json' <<<"$OUT" && [ ! -e "$S/window-open" ]; then
    ok "storage.json inexploitable ($bad) : refus, app non lancée"; else ko "storage.json '$bad' ($CODE) $OUT"; fi
  rm -f "$REAL/storage.json"
done
fi

# 30. « Une app Praxia tourne » : le vrai motif passé à pgrep voit aussi Praxia-essai.app, et pas un simple script.
cat > "$S/bin/pgrep-list" <<EOF
#!/usr/bin/env bash
[ "\$1" = -f ] || exit 2
grep -qE -- "\$2" "$S/ps-list"
EOF
chmod +x "$S/bin/pgrep-list"
for line in "/Applications/Praxia.app/Contents/MacOS/Praxia" "/Users/x/Desktop/Praxia-essai.app/Contents/MacOS/Praxia --flag" \
  "/Applications/Praxia.app/Contents/Frameworks/Praxia Helper (Renderer).app/Contents/MacOS/Praxia Helper (Renderer)"; do
  printf '/bin/bash scripts/release/ship-mac.sh 0.2.0\n%s\n' "$line" > "$S/ps-list"
  rm -f "$S/window-open"; PGREP="$S/bin/pgrep-list" probe
  if [[ $CODE -ne 0 ]] && grep -q 'tourne déjà' <<<"$OUT" && [ ! -e "$S/window-open" ]; then
    ok "app déjà lancée vue par le vrai motif : ${line##*/Desktop/}"; else ko "motif pgrep ($line, $CODE) $OUT"; fi
done
printf '/bin/bash scripts/release/ship-mac.sh 0.2.0\n/usr/bin/vim Praxia.app/notes\n' > "$S/ps-list"
rm -f "$S/window-open"
app_body "$PROBE_OK trap 'exit 0' TERM; touch $S/window-open; while :; do sleep 0.2; done"
PGREP="$S/bin/pgrep-list" probe
if [[ $CODE -eq 0 ]]; then ok "le motif ne voit ni ship-mac.sh ni un fichier nommé Praxia.app"; else ko "faux positif pgrep ($CODE) $OUT"; fi

# 31. Trousseau : élément « Safe Storage » déjà présent et inchangé ⇒ la sonde passe, mais dit que l'empreinte ne
#     conclut rien (une LECTURE ne la change pas) ; aucun « Trousseau intact » annoncé, jamais le compte affiché.
printf 'svce="@praxia/desktop Safe Storage"\nmdat="20260101"\nacct="compte-secret-a-ne-pas-afficher"\n' > "$S/keychain"
rm -f "$S/window-open"
app_body "$PROBE_OK touch $S/window-open; trap 'exit 0' TERM; while :; do sleep 0.2; done"
probe
if [[ $CODE -eq 0 ]] && grep -q "l'empreinte ne conclut rien quand l'élément existe déjà" <<<"$OUT" \
  && ! grep -qi 'Trousseau intact' <<<"$OUT" && ! grep -q 'compte-secret' <<<"$OUT"; then
  ok "élément Safe Storage préexistant : avertissement explicite, aucune conclusion"; else ko "Trousseau préexistant ($CODE) $OUT"; fi
rm -f "$S/keychain"
probe
if [[ $CODE -eq 0 ]] && ! grep -q "ne conclut rien" <<<"$OUT" && grep -q 'aucun élément Safe Storage' <<<"$OUT"; then
  ok "aucun élément Safe Storage avant ni après : seule la création est exclue, dit comme tel"; else ko "Trousseau absent ($CODE) $OUT"; fi
if ! grep -qE 'Trousseau factice (non )?prouvé|relevé par l.app via hasSwitch' "$LIB"; then
  ok "lib-smoke.sh ne présente plus mock-keychain=1 comme une preuve"; else ko "mock-keychain présenté comme preuve : $(grep -nE 'prouvé|hasSwitch' "$LIB")"; fi

# 26. Défaut A5 : le test tue lui-même tous ses faux processus (sans pkill) et vérifie qu'aucun ne reste.
kill_fakes
left=""
for _ in $(seq 1 20); do
  left=""
  if [ -f "$S/pids" ]; then while read -r p; do fake_alive "$p" && left="$left $p"; done < "$S/pids"; fi
  [ -z "$left" ] && break
  sleep 0.1
done
if [ -s "$S/pids" ] && [ -z "$left" ]; then ok "aucun faux processus restant ($(sort -u "$S/pids" | wc -l | tr -d ' ') inscrits, tous terminés)"; else ko "faux processus restants :$left"; fi

echo "probe-signed-app.test.sh : $PASS ok, $FAIL échec(s)"
(( FAIL == 0 ))
