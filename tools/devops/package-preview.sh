#!/usr/bin/env bash
set -euo pipefail

sha=${1:?Supply the tested main SHA}
output=${2:?Supply an absolute output directory}
[[ "$sha" =~ ^[0-9a-f]{40}$ && "$output" == /* ]]
[[ "$(git rev-parse HEAD)" == "$sha" ]]
if [[ -n "$(git ls-tree "$sha" -- .platform)" ]]; then
  printf 'Review the app platform configuration before packaging it with the preview proxy.\n' >&2
  exit 1
fi

tools=$(cd "$(dirname "$0")" && pwd)
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
node "$tools/package-release.mjs" "$sha" "$temp" db/schema.sql db/seed.sql
proxy=.platform/nginx/conf.d/elasticbeanstalk/00-intex-team-preview.conf
hook=.platform/hooks/postdeploy/50-verify-team-preview.sh
revision=public/preview-commit.txt
if git cat-file -e "$sha:$revision" 2>/dev/null; then
  printf 'The preview release marker path is reserved.\n' >&2
  exit 1
fi
mkdir -p "$temp/$(dirname "$proxy")" "$temp/$(dirname "$hook")" "$temp/$(dirname "$revision")" "$output"
git show "$sha:tools/devops/preview/nginx.conf" > "$temp/$proxy"
git show "$sha:tools/devops/preview/check.sh" > "$temp/$hook"
printf '%s\n' "$sha" > "$temp/$revision"
chmod 644 "$temp/$proxy" "$temp/$revision"
chmod 755 "$temp/$hook"
mtime=$(TZ=UTC git show -s --format=%cd --date=format:%Y%m%d%H%M.%S "$sha")
TZ=UTC touch -t "$mtime" "$temp/$proxy" "$temp/$hook" "$temp/$revision"
extensions=$(git ls-tree "$sha" -- .ebextensions)
(
  cd "$temp"
  # Preview options live on the preview environment. Keep production settings out.
  if [[ -n "$extensions" ]]; then
    zip -q -d "git-$sha.zip" '.ebextensions' '.ebextensions/*'
  fi
  # The instance hook runs locally before Beanstalk marks a deployment successful.
  export TZ=UTC
  zip -q -X "git-$sha.zip" "$proxy" "$hook" "$revision"
)
unzip -tq "$temp/git-$sha.zip"
mv "$temp/git-$sha.zip" "$output/preview-$sha.zip"
