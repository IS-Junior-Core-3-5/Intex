---
name: intex-integration-testing
description: Run pinned-commit INTEX checks, Linux production startup and homepage and health smoke tests in an isolated workspace.
---

Use `bash /absolute/path/to/trusted/tools/devops/isolate.sh <40-character-sha>` from the candidate Git repository. Review executable changes first and use a local Docker context and vetted, locally available Node 24 image. The script uses a Git export, installs locked dependencies with hooks disabled, and runs project checks and production startup without Internet, host credentials or Docker socket mounts.

The GitHub workflow uses a hosted runner, pinned actions and no AWS credentials. Record the actual checked-out SHA. Use `npm ci`, project tests, applicable builds and a smoke test against an assigned `PORT` in production mode. Confirm peer dependencies and native builds if introduced. Arrange a scoped isolated integration when a future feature genuinely needs a database or external system. Use synthetic records and mock services by default.

Review rendered pages on a mobile viewport and test scoped links, keyboard access and the approved content. Record every performed command and mark missing tools, absent tests and unrun checks accurately.
