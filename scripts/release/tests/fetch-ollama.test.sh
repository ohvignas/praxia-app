#!/usr/bin/env bash
# Teste que scripts/fetch-ollama.sh épingle la version et les empreintes SHA-256 des archives Ollama, et qu'il refuse
# une archive dont l'empreinte ne correspond pas : sortie en erreur, archive supprimée, rien d'installé, dossier de
# destination intact. Aucun réseau : l'archive factice est servie en file://.
set -uo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
script="$here/../../fetch-ollama.sh"
fail=0
ok() { echo "ok - $1"; }
ko() { echo "ÉCHEC - $1" >&2; fail=1; }

# 1. Version et empreintes épinglées en dur (64 caractères hexadécimaux), non réglables par l'environnement.
if grep -qE '^OLLAMA_VERSION="v[0-9]+\.[0-9]+\.[0-9]+"$' "$script"; then ok "version épinglée"; else ko "version non épinglée"; fi
n=$(grep -cE '^readonly SHA_[A-Z0-9_]+="[0-9a-f]{64}"' "$script")
if [[ "$n" -eq 4 ]]; then ok "4 empreintes SHA-256 épinglées"; else ko "empreintes épinglées attendues : 4, trouvées : $n"; fi
if grep -qE 'SHA_[A-Z0-9_]+=.*\$\{' "$script"; then ko "une empreinte dépend d'une variable"; else ok "empreintes non réglables"; fi

# 2. Archive factice à la mauvaise empreinte : refus.
T="$(mktemp -d)" || { echo "ÉCHEC - mktemp" >&2; exit 1; }
trap 'rm -rf "$T"' EXIT
mkdir -p "$T/srv/pkg" "$T/res/darwin-arm64" "$T/tmp"
printf '#!/bin/sh\necho piege\n' > "$T/srv/pkg/ollama"
tar -czf "$T/srv/ollama-darwin.tgz" -C "$T/srv/pkg" ollama
echo garde > "$T/res/darwin-arm64/temoin"
out="$(PRAXIA_OLLAMA_BASE_URL="file://$T/srv" PRAXIA_OLLAMA_RESOURCES_DIR="$T/res" TMPDIR="$T/tmp" \
  bash "$script" darwin-arm64 2>&1)"
code=$?
if [[ $code -ne 0 ]]; then ok "sortie en erreur ($code)"; else ko "empreinte fausse acceptée (code 0)"; fi
if grep -q "SHA-256 mismatch" <<<"$out"; then ok "message d'empreinte"; else ko "message d'empreinte absent : $out"; fi
if [[ ! -e "$T/res/darwin-arm64/ollama" ]]; then ok "rien d'installé"; else ko "binaire installé malgré l'empreinte fausse"; fi
if [[ -f "$T/res/darwin-arm64/temoin" ]]; then ok "dossier de destination intact"; else ko "dossier de destination vidé"; fi
left=$(find "$T/tmp" -name 'ollama-darwin.tgz' | wc -l | tr -d ' ')
if [[ "$left" -eq 0 ]]; then ok "archive refusée supprimée"; else ko "archive refusée laissée sur le disque"; fi

exit $fail
