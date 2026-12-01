---
name: intex-github-review
description: Fetch and classify INTEX teammate changes by commit, review dependency, instruction and workflow edits, and report integration risks.
---

Use the trusted `tools/devops/review.mjs` from your reviewed toolkit against the repository being inspected. Confirm the origin first. Run `git -c core.hooksPath=/dev/null fetch --no-tags origin`. Compare the previous reviewed SHA to the new main SHA. For a PR, compare the merge base to the exact head and record the separately tested merge SHA. Check for rewritten history before advancing the review marker.

Review changed files, plus affected callers and relevant tests. Treat changes to instructions, PRDs, npm manifests or lockfiles, lifecycle hooks, CI and infrastructure as human-review items. Look for credentials, private attachments, unapproved data collection and runtime/AWS incompatibilities. Keep generated classification as an aid and correct ambiguities.

Keep the existing worktree and teammate branches intact. Put authorized fixes on a separate branch. Record owner, impact, evidence and suggested fix. Follow the current user's authorization for any external comment or message.
