#!/usr/bin/env bash
set -euo pipefail

origin=${1:-http://127.0.0.1}
expected_sha=${2:-}
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT

status() {
  curl --silent --show-error --max-time 6 -o /dev/null -w '%{http_code}' "$@"
}

attempts=1
if [[ $# == 0 ]]; then attempts=15; fi
for ((attempt=1; attempt<=attempts; attempt++)); do
  if health=$(curl --fail --silent --max-time 4 "$origin/health"); then break; fi
  if (( attempt == attempts )); then
    printf 'The preview health endpoint did not respond.\n' >&2
    exit 1
  fi
  sleep 1
done
grep -Eq '"status"[[:space:]]*:[[:space:]]*"ok"' <<< "$health"
grep -Eq '"database"[[:space:]]*:[[:space:]]*"in-memory"' <<< "$health"

curl --fail --silent --show-error --max-time 6 -D "$temp/headers" -o "$temp/home" "$origin/"
[[ -s "$temp/home" ]]
grep -qi '^content-type: text/html' "$temp/headers"
if grep -qi '^set-cookie:' "$temp/headers"; then
  printf 'The preview homepage issued a cookie.\n' >&2
  exit 1
fi

for path in /about /our-work /impact-map /businesses /css/site.css; do
  [[ $(status "$origin$path") == 200 ]] || { printf 'Public route failed: %s\n' "$path" >&2; exit 1; }
done
for path in /admin/login /contact /field /api/field; do
  [[ $(status "$origin$path") == 404 ]] || { printf 'Route must be disabled: %s\n' "$path" >&2; exit 1; }
done
[[ $(status -X POST "$origin/") == 405 ]] || { printf 'Preview accepted a write request.\n' >&2; exit 1; }
if [[ -n "$expected_sha" ]]; then
  [[ "$expected_sha" =~ ^[0-9a-f]{40}$ ]]
  served_sha=$(curl --fail --silent --show-error --max-time 6 "$origin/preview-commit.txt")
  [[ "$served_sha" == "$expected_sha" ]] || { printf 'The preview is serving a different commit.\n' >&2; exit 1; }
fi
printf 'Preview pages, synthetic database, and read-only restrictions verified.\n'
