#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "Usage: $0 <https-repository-url>" >&2
  exit 1
fi

repository_url="$(
  node - "$1" <<'NODE'
const input = process.argv[2] ?? "";
try {
  const url = new URL(input);
  const hasUnsafePathEncoding = /[%\\]/.test(url.pathname) || /\\/.test(input);
  const isSafeRepositoryUrl =
    url.protocol === "https:" &&
    url.hostname.length > 0 &&
    url.username.length === 0 &&
    url.password.length === 0 &&
    url.search.length === 0 &&
    url.hash.length === 0 &&
    url.pathname.endsWith("/packs") &&
    !url.pathname.includes("//") &&
    !hasUnsafePathEncoding;
  if (!isSafeRepositoryUrl) process.exit(1);
  process.stdout.write(`${url.origin}${url.pathname}`);
} catch {
  process.exit(1);
}
NODE
)" || {
  echo "Error: repository URL must match https://*/packs" >&2
  exit 1
}

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd "$script_dir/../.." && pwd)"
target_dir="$repo_root/packages/desktop/resources/legal-packs"
target_file="$target_dir/repository-url.txt"

mkdir -p "$target_dir"
printf "%s\n" "$repository_url" > "$target_file"

echo "Wrote legal pack repository URL to $target_file"
