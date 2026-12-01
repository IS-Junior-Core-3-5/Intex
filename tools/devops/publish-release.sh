#!/usr/bin/env bash
set -euo pipefail

sha=${1:?Supply the verified main commit}
bundle=${2:?Supply the production bundle}
[[ "$sha" =~ ^[0-9a-f]{40}$ && "$(git rev-parse HEAD)" == "$sha" ]]
[[ -f "$bundle" ]]
export AWS_REGION=us-east-1 AWS_DEFAULT_REGION=us-east-1 AWS_PAGER=''
account=305740358700
[[ "$(aws sts get-caller-identity --query Account --output text)" == "$account" ]]
application=srca-intex
label="git-$sha"
bucket="elasticbeanstalk-$AWS_REGION-$account"
digest=$(shasum -a 256 "$bundle" | cut -d ' ' -f 1)
key="$application/production/github-releases/$sha-$digest.zip"

registered_source() {
  aws elasticbeanstalk describe-application-versions --application-name "$application" \
    --version-labels "$label" --query 'ApplicationVersions[0].SourceBundle.[S3Bucket,S3Key]' --output text
}

expected_source="$bucket"$'\t'"$key"
existing=$(registered_source)
if [[ "$existing" != None && -n "$existing" ]]; then
  if [[ "$existing" != "$expected_source" ]]; then
    printf 'Version %s is already registered with a different source bundle.\n' "$label" >&2
    exit 1
  fi
else
  if ! aws s3api put-object --bucket "$bucket" --key "$key" --body "$bundle" \
      --if-none-match '*' --metadata "commit=$sha,sha256=$digest" --query ETag --output text; then
    stored_digest=$(aws s3api head-object --bucket "$bucket" --key "$key" --query Metadata.sha256 --output text)
    [[ "$stored_digest" == "$digest" ]]
  fi
  if ! aws elasticbeanstalk create-application-version --application-name "$application" --version-label "$label" \
      --description "GitHub-tested main commit $sha. Ready for manual deployment." \
      --source-bundle "S3Bucket=$bucket,S3Key=$key" --query ApplicationVersion.VersionLabel --output text; then
    [[ "$(registered_source)" == "$expected_source" ]]
  fi
fi
printf '%s is available under Elastic Beanstalk Application versions.\n' "$label"
