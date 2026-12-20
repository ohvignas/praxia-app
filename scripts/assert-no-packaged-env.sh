#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd -- "$script_dir/.." && pwd)"

if [ "$#" -gt 0 ]; then
  roots=("$@")
else
  roots=(
    "$repo_root/packages/desktop/resources"
  )
fi

matches="$(
  find "${roots[@]}" \
    -path "*/node_modules/*" -prune -o \
    \( -name ".env" -o -name ".env.*" \) \
    ! -name ".env.example" \
    -print
)"

if [[ -n "$matches" ]]; then
  echo "Refusing to package Praxia with .env files in runtime resources." >&2
  echo "$matches" >&2
  exit 1
fi
