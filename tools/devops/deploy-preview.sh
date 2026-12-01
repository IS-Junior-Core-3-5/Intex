#!/usr/bin/env bash
set -euo pipefail

sha=${1:?Supply the tested main SHA}
bundle=${2:?Supply the preview bundle}
[[ "$sha" =~ ^[0-9a-f]{40}$ && -f "$bundle" && "$(git rev-parse HEAD)" == "$sha" ]]
export AWS_REGION=us-east-1 AWS_DEFAULT_REGION=us-east-1 AWS_PAGER=''
application=srca-intex
environment=srca-intex-team
host=srca-intex-team-f26.us-east-1.elasticbeanstalk.com
tools=$(cd "$(dirname "$0")" && pwd)
label="preview-$sha"

current_main() {
  git ls-remote --exit-code origin refs/heads/main | cut -f 1
}

environment_state() {
  aws elasticbeanstalk describe-environments --application-name "$application" --environment-names "$environment" \
    --query 'Environments[0].[Status,Health,VersionLabel,CNAME]' --output text
}

wait_for_green() {
  local expected=$1 attempt state health version domain
  for attempt in {1..36}; do
    if read -r state health version domain <<< "$(environment_state)" &&
       [[ "$state" == Ready && "$health" == Green && "$version" == "$expected" && "$domain" == "$host" ]] &&
       bash "$tools/preview/check.sh" "http://$host"; then
      return 0
    fi
    if [[ "$attempt" != 36 ]]; then sleep 10; fi
  done
  return 1
}

main_tip=$(current_main)
if [[ "$main_tip" != "$sha" ]]; then
  printf 'A newer main commit exists. Skipping %s.\n' "$sha"
  exit 0
fi

account=$(aws sts get-caller-identity --query Account --output text)
[[ "$account" =~ ^[0-9]{8}8700$ ]]
bucket="elasticbeanstalk-$AWS_REGION-$account"
snapshot=$(environment_state)
read -r state health previous domain <<< "$snapshot"
[[ "$state" == Ready && "$health" == Green && "$domain" == "$host" && "$previous" =~ ^preview-[0-9a-f]{40}$ ]]
mode=$(aws elasticbeanstalk describe-configuration-settings --application-name "$application" --environment-name "$environment" \
  --query 'ConfigurationSettings[?DeploymentStatus==`deployed`]|[0].OptionSettings[?Namespace==`aws:elasticbeanstalk:application:environment` && OptionName==`NODE_ENV`].Value|[0]' --output text)
[[ "$mode" == development ]]
bash "$tools/preview/check.sh" "http://$host"
if [[ "$previous" == "$label" ]]; then
  printf '%s is already running and verified.\n' "$sha"
  exit 0
fi

digest=$(shasum -a 256 "$bundle" | cut -d ' ' -f 1)
key="$application/team-preview/$sha-$digest.zip"
stored_version=$(aws elasticbeanstalk describe-application-versions \
  --application-name "$application" --version-labels "$label" \
  --query 'ApplicationVersions[0].[Status,SourceBundle.S3Bucket,SourceBundle.S3Key]' --output text)
read -r version_status stored_bucket stored_key <<< "$stored_version"
if [[ "$version_status" == None || -z "$version_status" ]]; then
  if ! aws s3api put-object --bucket "$bucket" --key "$key" --body "$bundle" \
      --if-none-match '*' --metadata "sha256=$digest" --query ETag --output text; then
    stored_digest=$(aws s3api head-object --bucket "$bucket" --key "$key" --query Metadata.sha256 --output text)
    [[ "$stored_digest" == "$digest" ]]
  fi
  aws elasticbeanstalk create-application-version --application-name "$application" --version-label "$label" \
    --description "Read-only synthetic team preview from $sha" --source-bundle "S3Bucket=$bucket,S3Key=$key" \
    --process --query ApplicationVersion.VersionLabel --output text
else
  [[ "$stored_bucket" == "$bucket" && "$stored_key" == "$key" ]]
fi
for attempt in {1..20}; do
  version_status=$(aws elasticbeanstalk describe-application-versions --application-name "$application" \
    --version-labels "$label" --query 'ApplicationVersions[0].Status' --output text)
  if [[ "$version_status" == PROCESSED ]]; then break; fi
  if [[ "$version_status" == FAILED ]]; then exit 1; fi
  if [[ "$attempt" != 20 ]]; then sleep 3; fi
done
[[ "$version_status" == PROCESSED ]]

main_tip=$(current_main)
if [[ "$main_tip" != "$sha" ]]; then
  printf 'A newer main commit exists. Skipping the environment update for %s.\n' "$sha"
  exit 0
fi
snapshot=$(environment_state)
read -r state health current domain <<< "$snapshot"
[[ "$state" == Ready && "$health" == Green && "$current" == "$previous" && "$domain" == "$host" ]]
aws elasticbeanstalk update-environment --environment-name "$environment" --version-label "$label" \
  --query '[EnvironmentName,VersionLabel,Status]' --output text
if wait_for_green "$label"; then
  printf 'Verified %s at http://%s/\n' "$sha" "$host"
  exit 0
fi

# Only roll back our own change, never an overlapping update by another operator.
snapshot=$(environment_state)
read -r state _ current domain <<< "$snapshot"
if [[ "$state" == Ready && "$current" == "$label" && "$domain" == "$host" ]]; then
  aws elasticbeanstalk update-environment --environment-name "$environment" --version-label "$previous" \
    --query '[EnvironmentName,VersionLabel,Status]' --output text
  if wait_for_green "$previous"; then
    printf 'Preview checks failed. Restored and verified %s.\n' "$previous" >&2
    exit 1
  fi
fi
printf 'Preview checks failed. Inspect the Beanstalk environment before retrying.\n' >&2
exit 1
