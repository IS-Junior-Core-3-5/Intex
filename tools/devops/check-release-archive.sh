#!/usr/bin/env bash
set -euo pipefail

archive=$(realpath "${1:?Usage: check-release-archive.sh <release.zip>}")
repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
pg_bin=$(pg_config --bindir)
work=$(mktemp -d /tmp/intex-archive.XXXXXX)
cleanup() {
  if [[ -f "$work/postgres/postmaster.pid" ]]; then
    "$pg_bin/pg_ctl" -D "$work/postgres" -m immediate -w stop
  fi
  rm -rf "$work"
}
trap cleanup EXIT

unzip -tq "$archive"
unzip -q "$archive" -d "$work/app"
mkdir "$work/home"
port=$(node -e 'const s=require("node:net").createServer(); s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
"$pg_bin/initdb" -D "$work/postgres" -U intex_archive --auth=trust --no-locale --encoding=UTF8 > "$work/init.log" 2>&1 || { cat "$work/init.log"; exit 1; }
"$pg_bin/pg_ctl" -D "$work/postgres" -l "$work/postgres.log" \
  -o "-p $port -c listen_addresses=127.0.0.1 -c unix_socket_directories=$work" -w start || { cat "$work/postgres.log"; exit 1; }
connection="postgresql://intex_archive@127.0.0.1:$port/srca"
env -i PATH="$PATH" "$pg_bin/createdb" -h 127.0.0.1 -p "$port" -U intex_archive srca
env -i PATH="$PATH" "$pg_bin/psql" -X -v ON_ERROR_STOP=1 -q "$connection" \
  -f "$repo/db/schema.sql" -f "$repo/db/seed.sql"
(
  cd "$work/app"
  env -i PATH="$PATH" HOME="$work/home" npm ci --omit=dev --ignore-scripts --no-fund --no-audit
  env -i PATH="$PATH" HOME="$work/home" node "$repo/tools/devops/verify.mjs" smoke "$port"
)
