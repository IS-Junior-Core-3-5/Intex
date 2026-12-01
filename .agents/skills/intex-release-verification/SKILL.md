---
name: intex-release-verification
description: Verify and package an approved INTEX main commit, validate the Elastic Beanstalk rollout, and prepare restoration of the last known-good release.
---

Fetch main again and confirm the full approved SHA, merged feature PR, matching test evidence and target AWS account, region and environment. Check that the workspace has reviewed the runtime and the archive path list. Use `node tools/devops/package-release.mjs <sha> <absolute-output-directory>` with reviewed extra runtime paths if needed. Inspect the ZIP inventory, record its SHA-256 and use `git-<sha>` as the Beanstalk version label.

With explicit deploy approval, record the active and last known-good versions, upload immutable bytes under the checksum, create the app version and deploy that version. Confirm version label, EB Ready/Green and target health. Run `node tools/devops/verify.mjs public https://<hostname>` and manually verify mobile rendering, assets and logs. If runtime scripts or AWS platform configuration differ from CI, obtain release evidence for the actual production behavior.

If the rollout fails, freeze promotion, record events and scrub logs. Under the agreed rollback approval, select the retained prior known-good application version and repeat the verification. A first release has no known-good version. Agree the first-release recovery decision ahead of deployment and keep data migration recovery separate. Protect retained versions and saved configuration during cleanup.
