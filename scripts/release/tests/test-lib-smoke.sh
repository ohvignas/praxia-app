#!/usr/bin/env bash
# Tests unitaires pour scripts/release/lib-smoke.sh
# Teste wait_for_backend_health en isolation, sans build réel.
set -euo pipefail

LIB_SMOKE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/lib-smoke.sh"

PASS=0
FAIL=0

ok()   { echo "  ✓ $1"; PASS=$((PASS+1)); }
fail() { echo "  ✗ $1"; FAIL=$((FAIL+1)); }

echo "=== test-lib-smoke.sh ==="

# ── Source de lib-smoke.sh ────────────────────────────────────────────────────
if ! source "$LIB_SMOKE" 2>/dev/null; then
  echo "ERREUR: impossible de sourcer $LIB_SMOKE" >&2
  exit 1
fi

# ── Cas SAIN : serveur HTTP local disponible ──────────────────────────────────
# Trouve un port libre dans la plage 19000-19999
FREE_PORT=""
for p in $(seq 19000 19050); do
  if ! lsof -iTCP:"$p" -sTCP:LISTEN -t >/dev/null 2>&1; then
    FREE_PORT="$p"
    break
  fi
done
if [ -z "$FREE_PORT" ]; then
  echo "ERREUR: aucun port libre trouvé dans 19000-19050" >&2
  exit 1
fi

# Lance un serveur HTTP minimal en arrière-plan
python3 -m http.server "$FREE_PORT" --bind 127.0.0.1 >/dev/null 2>&1 &
SERVER_PID=$!
# Assure l'arrêt du serveur en fin de test, même en cas d'erreur
cleanup() { kill "$SERVER_PID" 2>/dev/null || true; }
trap cleanup EXIT

# Petit délai pour que le serveur soit prêt
sleep 0.5

echo "--- cas SAIN (port $FREE_PORT ouvert) ---"
if wait_for_backend_health "http://127.0.0.1:${FREE_PORT}/" 5; then
  ok "wait_for_backend_health retourne 0 quand le serveur répond"
else
  fail "wait_for_backend_health devrait retourner 0 mais a retourné $?"
fi

# ── Cas TIMEOUT : port fermé ──────────────────────────────────────────────────
# Trouve un second port fermé
CLOSED_PORT=""
for p in $(seq 19051 19100); do
  if ! lsof -iTCP:"$p" -sTCP:LISTEN -t >/dev/null 2>&1; then
    CLOSED_PORT="$p"
    break
  fi
done
if [ -z "$CLOSED_PORT" ]; then
  echo "ERREUR: aucun port fermé trouvé dans 19051-19100" >&2
  exit 1
fi

echo "--- cas TIMEOUT (port $CLOSED_PORT fermé, timeout 2s) ---"
before="$(date +%s)"
if wait_for_backend_health "http://127.0.0.1:${CLOSED_PORT}/" 2; then
  fail "wait_for_backend_health devrait retourner 1 (timeout) mais a retourné 0"
else
  ok "wait_for_backend_health retourne 1 quand le port est fermé"
fi
after="$(date +%s)"
elapsed=$(( after - before ))
# Le timeout demandé est 2s ; on tolère 1–6s (curl -m 2 + overhead)
if [ "$elapsed" -ge 1 ] && [ "$elapsed" -le 6 ]; then
  ok "délai respecté (~${elapsed}s pour timeout=2)"
else
  fail "délai inattendu : ${elapsed}s pour timeout=2 (attendu 1-6s)"
fi

# ── Résumé ────────────────────────────────────────────────────────────────────
echo
echo "Résultat : $PASS passés, $FAIL échoués"
if [ "$FAIL" -gt 0 ]; then
  exit 1
fi
