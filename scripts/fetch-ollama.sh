#!/usr/bin/env bash
# Télécharge le binaire Ollama officiel pour la plateforme courante (ou toutes
# si --all), vérifie le SHA-256 contre une liste pinned, et installe le binaire
# dans packages/desktop/resources/ollama/{platform-arch}/ollama[.exe].
#
# Usage :
#   scripts/fetch-ollama.sh                # plateforme courante uniquement
#   scripts/fetch-ollama.sh darwin-x64     # cible explicite
#   scripts/fetch-ollama.sh --all          # toutes les plateformes (CI release)
#
# Source : https://github.com/ollama/ollama/releases/tag/v0.40.14
set -euo pipefail

OLLAMA_VERSION="v0.40.14"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RESOURCES_DIR="${PRAXIA_OLLAMA_RESOURCES_DIR:-${REPO_ROOT}/packages/desktop/resources/ollama}"
# PRAXIA_OLLAMA_BASE_URL sert aux tests (scripts/release/tests/fetch-ollama.test.sh, archive locale en file://).
# Les empreintes ci-dessous ne sont jamais réglables : toute archive, d'où qu'elle vienne, doit avoir l'empreinte
# épinglée, sinon elle est supprimée et rien n'est installé (la vérification précède l'extraction).
BASE_URL="${PRAXIA_OLLAMA_BASE_URL:-https://github.com/ollama/ollama/releases/download/${OLLAMA_VERSION}}"

# SHA-256 attendus — GitHub release assets v0.40.14.
# IMPORTANT: si on bump OLLAMA_VERSION, regénérer ces hashes avec
#   gh release view ${OLLAMA_VERSION} --repo ollama/ollama --json assets
readonly SHA_DARWIN="f3bf9a528e908da0da5a2b3a4ad3252a369d62186501dc4880261e8d9023bff5"        # ollama-darwin.tgz
readonly SHA_LINUX_AMD64="993e83d08c3d13d17c55009a3e2664c8a25445e644aec3a68bef5abb6abce67d"  # ollama-linux-amd64.tar.zst
readonly SHA_LINUX_ARM64="39bb333b7b4c0bafcdd7fad35eab1ae9aaf4518ea0f2c731de4376e3a29c94d0"  # ollama-linux-arm64.tar.zst
readonly SHA_WIN_AMD64="65d68cade6cf6375f398b518224f8c8a15e062387f38cf477abfc848de7e7e29"    # ollama-windows-amd64.zip

# Vérifie un sha256 et abort si mismatch.
verify_sha256() {
  local file="$1"
  local expected="$2"
  local actual

  if command -v sha256sum >/dev/null 2>&1; then
    actual="$(sha256sum "$file" | awk '{print $1}')"
  elif command -v shasum >/dev/null 2>&1; then
    actual="$(shasum -a 256 "$file" | awk '{print $1}')"
  else
    echo "ERROR: ni sha256sum ni shasum disponible" >&2
    exit 1
  fi

  if [[ "$actual" != "$expected" ]]; then
    echo "ERROR: SHA-256 mismatch pour $file" >&2
    echo "  attendu: $expected" >&2
    echo "  obtenu : $actual" >&2
    rm -f "$file"
    exit 1
  fi
  echo "  ✓ SHA-256 OK"
}

download() {
  local url="$1"
  local dest="$2"
  echo "  ↓ $url"
  curl -fsSL -o "$dest" "$url"
}

fetch_darwin() {
  local arch_dir="$1"  # darwin-arm64 ou darwin-x64
  local out_dir="${RESOURCES_DIR}/${arch_dir}"
  mkdir -p "$out_dir"
  local tmp
  tmp="$(mktemp -d)"
  local tgz="${tmp}/ollama-darwin.tgz"
  download "${BASE_URL}/ollama-darwin.tgz" "$tgz"
  verify_sha256 "$tgz" "$SHA_DARWIN"
  tar -xzf "$tgz" -C "$tmp"
  if [[ ! -f "${tmp}/ollama" ]]; then
    echo "ERROR: ollama introuvable dans le tgz Darwin" >&2
    exit 1
  fi
  chmod +x "${tmp}/ollama"
  rm -rf "${out_dir:?}/"*
  find "$tmp" -mindepth 1 -maxdepth 1 ! -name "ollama-darwin.tgz" -exec mv {} "$out_dir" \;
  rm -rf "$tmp"
  echo "  → ${out_dir}/"
}

fetch_linux() {
  local arch="$1"  # amd64 ou arm64
  local arch_dir
  local expected_sha
  case "$arch" in
    amd64) arch_dir="linux-x64"; expected_sha="$SHA_LINUX_AMD64" ;;
    arm64) arch_dir="linux-arm64"; expected_sha="$SHA_LINUX_ARM64" ;;
    *) echo "arch linux non supportée: $arch" >&2; exit 1 ;;
  esac
  local out_dir="${RESOURCES_DIR}/${arch_dir}"
  mkdir -p "$out_dir"
  local tmp
  tmp="$(mktemp -d)"
  local archive="${tmp}/ollama.tar.zst"
  download "${BASE_URL}/ollama-linux-${arch}.tar.zst" "$archive"
  verify_sha256 "$archive" "$expected_sha"
  tar --zstd -xf "$archive" -C "$tmp"
  # Le tarball contient bin/ollama + lib/ — on garde uniquement bin/ollama (binaire statique).
  if [[ ! -f "${tmp}/bin/ollama" ]]; then
    echo "ERROR: bin/ollama introuvable dans le tgz" >&2
    exit 1
  fi
  chmod +x "${tmp}/bin/ollama"
  mv "${tmp}/bin/ollama" "${out_dir}/ollama"
  rm -rf "$tmp"
  echo "  → ${out_dir}/ollama"
}

fetch_windows() {
  local out_dir="${RESOURCES_DIR}/win32-x64"
  mkdir -p "$out_dir"
  local tmp
  tmp="$(mktemp -d)"
  local zip="${tmp}/ollama.zip"
  download "${BASE_URL}/ollama-windows-amd64.zip" "$zip"
  verify_sha256 "$zip" "$SHA_WIN_AMD64"
  if ! command -v unzip >/dev/null 2>&1; then
    echo "ERROR: unzip requis pour extraire le binaire Windows" >&2
    exit 1
  fi
  unzip -q "$zip" -d "$tmp"
  if [[ ! -f "${tmp}/ollama.exe" ]]; then
    echo "ERROR: ollama.exe introuvable dans le zip" >&2
    exit 1
  fi
  mv "${tmp}/ollama.exe" "${out_dir}/ollama.exe"
  rm -rf "$tmp"
  echo "  → ${out_dir}/ollama.exe"
}

current_platform() {
  local uname_s uname_m
  uname_s="$(uname -s)"
  uname_m="$(uname -m)"
  case "$uname_s-$uname_m" in
    Darwin-arm64) echo "darwin-arm64" ;;
    Darwin-x86_64) echo "darwin-x64" ;;
    Linux-x86_64) echo "linux-x64" ;;
    Linux-aarch64|Linux-arm64) echo "linux-arm64" ;;
    *) echo "unsupported" ;;
  esac
}

main() {
  local mode="${1:-current}"

  if [[ "$mode" == "--all" ]]; then
    echo "→ fetch toutes les plateformes Ollama ${OLLAMA_VERSION}"
    fetch_darwin "darwin-arm64"
    # darwin-x64 utilise le même binaire universal :
    mkdir -p "${RESOURCES_DIR}/darwin-x64"
    cp "${RESOURCES_DIR}/darwin-arm64/ollama" "${RESOURCES_DIR}/darwin-x64/ollama"
    echo "  → ${RESOURCES_DIR}/darwin-x64/ollama (universal, copié de darwin-arm64)"
    fetch_linux "amd64"
    fetch_windows
    return 0
  fi

  local platform
  if [[ "$mode" == "current" ]]; then
    platform="$(current_platform)"
  else
    platform="$mode"
  fi
  echo "→ fetch Ollama ${OLLAMA_VERSION} pour ${platform}"

  case "$platform" in
    darwin-arm64|darwin-x64) fetch_darwin "$platform" ;;
    linux-x64) fetch_linux "amd64" ;;
    linux-arm64) fetch_linux "arm64" ;;
    win32-x64) fetch_windows ;;
    *)
      echo "ERROR: plateforme courante non supportée ($platform)" >&2
      exit 1
      ;;
  esac

  echo "✓ done"
}

main "$@"
