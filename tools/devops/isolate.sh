#!/usr/bin/env bash
set -euo pipefail
if [[ $# -ne 1 || ! "$1" =~ ^[0-9a-f]{40}$ ]]; then
  printf 'Usage from the candidate repository: bash isolate.sh <40-character-sha>\n' >&2
  exit 2
fi

sha=$1
base_image=${INTEX_NODE_IMAGE:-node:24-bookworm-slim}
tool_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
temp=$(mktemp -d)
image="intex-verify:${sha:0:12}-${temp##*.}"
cleanup() {
  docker image rm "$image" >/dev/null 2>&1 || true
  rm -rf -- "$temp"
}
trap cleanup EXIT

docker image inspect "$base_image" >/dev/null || {
  printf 'A running Docker daemon and locally available Node image are required: %s\n' "$base_image" >&2
  exit 1
}
mkdir "$temp/candidate"
git archive --format=tar "$sha" | tar -x -C "$temp/candidate"
cp "$tool_dir/verify.mjs" "$temp/verify.mjs"
docker build --pull=false --tag "$image" --build-arg "NODE_IMAGE=$base_image" --file - "$temp" <<'DOCKER'
ARG NODE_IMAGE
FROM ${NODE_IMAGE}
ENV AWS_EC2_METADATA_DISABLED=true
WORKDIR /verify
COPY --chown=node:node verify.mjs /verify/verify.mjs
COPY --chown=node:node candidate/package.json candidate/package-lock.json /verify/app/
RUN chown node:node /verify/app
USER node
WORKDIR /verify/app
RUN npm ci --ignore-scripts --no-audit --no-fund
DOCKER

# Mount only an immutable export of the candidate. Copy it into the disposable
# container so that application builds can write their output.
docker run --rm --network none --cap-drop ALL --security-opt no-new-privileges \
  --memory 1g --cpus 2 --pids-limit 128 \
  --mount "type=bind,source=$temp/candidate,target=/candidate,readonly" \
  "$image" sh -eu -c '
    cp -R /candidate/. .
    node /verify/verify.mjs preflight
    npm run --if-present lint
    npm test
    npm run --if-present build
    npm prune --omit=dev --ignore-scripts --offline --no-audit --no-fund
    node /verify/verify.mjs smoke
  '
