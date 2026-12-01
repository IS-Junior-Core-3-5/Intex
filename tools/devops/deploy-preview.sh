#!/usr/bin/env bash
set -euo pipefail

sha=${1:?Supply the tested main SHA}
bundle=${2:?Supply the preview bundle}
[[ "$sha" =~ ^[0-9a-f]{40}$ && -f "$bundle" && "$(git rev-parse HEAD)" == "$sha" ]]
export AWS_REGION=us-east-1 AWS_DEFAULT_REGION=us-east-1 AWS_PAGER=''
account=305740358700
bucket="srca-intex-preview-rollout-$account-$AWS_REGION"
pipeline=srca-intex-team-rollout
host=srca-intex-team-f26.us-east-1.elasticbeanstalk.com
tools=$(cd "$(dirname "$0")" && pwd)
origin="http://$host"

current_main() {
  git ls-remote --exit-code origin refs/heads/main | cut -f 1
}

environment_state() {
  aws elasticbeanstalk describe-environments --application-name srca-intex --environment-names srca-intex-team \
    --query 'Environments[0].[Status,Health,VersionLabel,CNAME]' --output text
}

if [[ "$(current_main)" != "$sha" ]]; then
  printf 'A newer main commit exists. Skipping %s.\n' "$sha"
  exit 0
fi
[[ "$(aws sts get-caller-identity --query Account --output text)" == "$account" ]]
[[ "$(unzip -p "$bundle" public/preview-commit.txt)" == "$sha" ]]

read -r state health previous domain <<< "$(environment_state)"
[[ "$state" == Ready && "$health" == Green && "$domain" == "$host" && "$previous" != None ]]
bash "$tools/preview/check.sh" "$origin"
if [[ "$(curl --silent --fail --max-time 6 "$origin/preview-commit.txt" || true)" == "$sha" ]]; then
  printf '%s is already running and verified.\n' "$sha"
  exit 0
fi
printf 'Previous healthy Beanstalk version: %s\n' "$previous"

version=$(aws s3api put-object --bucket "$bucket" --key incoming/team-preview.zip --body "$bundle" \
  --checksum-algorithm SHA256 --metadata "commit=$sha" --query VersionId --output text)
[[ -n "$version" && "$version" != None && "$version" != null ]]
if [[ "$(current_main)" != "$sha" ]]; then
  printf 'A newer main commit exists. Skipping rollout for %s.\n' "$sha"
  exit 0
fi

execution=$(aws codepipeline start-pipeline-execution --name "$pipeline" \
  --source-revisions "actionName=PreviewBundle,revisionType=S3_OBJECT_VERSION_ID,revisionValue=$version" \
  --client-request-token "$sha-${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-1}" \
  --query pipelineExecutionId --output text)
printf 'Started CodePipeline execution %s with S3 version %s.\n' "$execution" "$version"

for attempt in {1..48}; do
  status=$(aws codepipeline get-pipeline-execution --pipeline-name "$pipeline" --pipeline-execution-id "$execution" \
    --query pipelineExecution.status --output text)
  case "$status" in
    Succeeded) break ;;
    InProgress|Stopping) sleep 15 ;;
    *) printf 'CodePipeline execution %s ended in %s. Previous version was %s.\n' "$execution" "$status" "$previous" >&2; exit 1 ;;
  esac
done
[[ "$status" == Succeeded ]]

for attempt in {1..12}; do
  if read -r state health deployed domain <<< "$(environment_state)" &&
     [[ "$state" == Ready && "$health" == Green && "$domain" == "$host" ]] &&
     bash "$tools/preview/check.sh" "$origin" "$sha"; then
    printf 'Verified %s at %s with Beanstalk version %s.\n' "$sha" "$origin" "$deployed"
    exit 0
  fi
  sleep 10
done
printf 'Live preview verification failed. Previous version was %s.\n' "$previous" >&2
exit 1
