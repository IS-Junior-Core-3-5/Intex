# INTEX verification workflow

Review the files and their source commit before running any candidate code. Use Node 24, Git and a hosted GitHub runner or a local Docker engine. The AWS inventory script uses an authorized AWS CLI session separately. Neither the CI workflow nor the local tester receives an AWS profile, cloud credentials or a deployment trigger.

## Review and test

From a clean integration clone, verify `origin` and fetch without switching or merging:

```sh
git -c core.hooksPath=/dev/null fetch --no-tags origin
git rev-parse origin/main
node /path/to/reviewed/tools/devops/review.mjs <last-reviewed-sha> <candidate-ref>
git diff <review-base-sha> <candidate-sha> --
bash /path/to/reviewed/tools/devops/isolate.sh <full-candidate-sha>
```

Use the PR merge base for teammate branches. Keep separate records for the PR head, temporary GitHub PR merge commit and actual merged main commit. Record the reviewed SHAs in your private release notes. Run the local script from a verified local Docker context with a vetted Node 24 image already available. Override `INTEX_NODE_IMAGE` for a locally available release-aligned image. Its build installs packages from the lockfile before app code can run. The final container has no Internet and mounts only the read-only candidate archive. Native or build-time install hooks require a reviewed testing change and matching Beanstalk evidence.

GitHub runs checks for pushes and pull requests. Each checked-out revision must supply the `npm start` and `npm test` commands, return HTTP 200 with HTML at `/`, and return HTTP 200 at `/health` using the supplied `PORT`. This CI smoke test uses production dependencies and the synthetic database on Linux. Verify production startup with the configured RDS independently before approving a release. If a future release compiles runtime output generated outside Git, explicitly review and adapt artifact packaging and verification together.

## Inventory and release

```sh
bash tools/devops/aws-inventory.sh <region> [profile]
node tools/devops/package-release.mjs <approved-main-sha> <absolute-output-directory>
node tools/devops/verify.mjs public https://<public-hostname>
```

Run inventory in a trusted shell, outside any application process. Only run packaging after a fresh main fetch, exact-SHA tests and approval. The packager checks the recorded origin, the fetched main SHA and the runtime path allowlist. Review the bundle before upload. Supply any additional runtime paths explicitly, keep the resulting ZIP checksum, and verify that the archived contents match what you tested. Handle account, DNS and rollback decisions in the release approval. Keep at least the previous known-good version and its source bundle.

Report per candidate. Include base and candidate SHA, changed paths and categories, affected requirements, actual checks and results, security, Beanstalk compatibility, infrastructure and cost changes, readiness, and required decisions. Keep credentials, private course materials and client data out of the report and the repo.

## Automatic team preview

Successful pushes to `main` package the tested SHA with synthetic data and the preview proxy. The GitHub OIDC role can upload only the versioned preview input and start the preview CodePipeline execution. The pipeline deploys only to the existing view-only Beanstalk preview in `us-east-1`. The workflow checks the live SHA and public routes. Production deploys and RDS use separate credentials.

Deploy `preview/pipeline.yml` with `EnableRollout=false`, seed the source from an already-tested preview ZIP, and redeploy that stack with `EnableRollout=true`. Reconcile `preview/oidc.yml` before enabling the GitHub job. The existing GitHub Actions variable `INTEX_PREVIEW_DEPLOY_ROLE_ARN` points to the OIDC role.

Keep the previous verified Beanstalk version and its source. To roll back, pause new deploys, redeploy the previous known-good version in the Beanstalk console, then verify environment health and the public routes with `bash tools/devops/preview/check.sh <preview-url>`. The workflow records the previous version label before submitting a release.
