#!/usr/bin/env bash
# Deploys a GitHub-tested main commit (already registered as git-<sha> by publish-release.sh)
# to the production Beanstalk environment, waits for it to be healthy, and checks the live site.
# If the new version doesn't come up healthy, it redeploys the version that was running before.
set -euo pipefail

sha=${1:?Supply the tested main SHA}
[[ "$sha" =~ ^[0-9a-f]{40}$ && "$(git rev-parse HEAD)" == "$sha" ]]
export AWS_REGION=us-east-1 AWS_DEFAULT_REGION=us-east-1 AWS_PAGER=''
application=srca-intex
environment=srca-intex-team
site=https://solomonrise.3-05.is404.net
label="git-$sha"

[[ "$(aws sts get-caller-identity --query Account --output text)" == 305740358700 ]]

# Skip superseded commits: only the newest main commit is deployed.
if [[ "$(git ls-remote --exit-code origin refs/heads/main | cut -f 1)" != "$sha" ]]; then
  printf 'A newer main commit exists. Skipping %s.\n' "$sha"
  exit 0
fi

environment_state() {
  aws elasticbeanstalk describe-environments --application-name "$application" --environment-names "$environment" \
    --query 'Environments[0].[Status,Health,VersionLabel]' --output text
}

site_ok() {
  curl -fsS --max-time 15 "$site/health" | grep -q '"status":"ok"' &&
    curl -fsS --max-time 15 -o /dev/null "$site/"
}

# Wait until the environment is Ready and Green on the expected version, then check the live site.
wait_for() {
  local expected=$1 attempt state health version
  for attempt in {1..60}; do
    read -r state health version <<< "$(environment_state)"
    if [[ "$state" == Ready && "$health" == Green && "$version" == "$expected" ]] && site_ok; then
      return 0
    fi
    sleep 10
  done
  return 1
}

# Don't start a deploy while another update is in progress.
for attempt in {1..60}; do
  read -r state health previous <<< "$(environment_state)"
  [[ "$state" == Ready ]] && break
  sleep 10
done
[[ "$state" == Ready ]]

if [[ "$previous" == "$label" ]]; then
  printf '%s is already running.\n' "$label"
  site_ok
  exit 0
fi

printf 'Deploying %s (replacing %s).\n' "$label" "$previous"
aws elasticbeanstalk update-environment --application-name "$application" --environment-name "$environment" \
  --version-label "$label" --query VersionLabel --output text

if wait_for "$label"; then
  printf '%s is live and healthy at %s.\n' "$label" "$site"
  exit 0
fi

printf '%s did not become healthy. Rolling back to %s.\n' "$label" "$previous" >&2
read -r state health version <<< "$(environment_state)"
for attempt in {1..60}; do
  [[ "$state" == Ready ]] && break
  sleep 10
  read -r state health version <<< "$(environment_state)"
done
aws elasticbeanstalk update-environment --application-name "$application" --environment-name "$environment" \
  --version-label "$previous" --query VersionLabel --output text
wait_for "$previous" || printf 'Rollback to %s also failed health checks. Check Beanstalk events.\n' "$previous" >&2
exit 1
