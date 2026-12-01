---
name: intex-aws-infrastructure
description: Inventory AWS for INTEX, compare VPC and Beanstalk options, and prepare scoped architecture, IAM, cost and provisioning approvals.
---

Use `bash tools/devops/aws-inventory.sh <region> [profile]` with an authorized session. Keep account and inventory evidence private. CloudShell can supply read-only evidence when the local CLI is unavailable. Review actual project ownership, VPC and connected CIDRs, platform, AZs, service access, DNS control and quotas before proposing changes.

Propose Node.js on Amazon Linux 2023 behind a public ALB in two AZs. Start at one app instance when the sprint permits it. Show inbound paths, outbound connectivity, service-role and instance-profile grants, retention, spend drivers, resource names and cleanup. Verify vendor rates and separate first-sprint line items from final scope. Use a CloudFormation change set for a reviewed VPC template if authorized.

Get explicit approval before writing to AWS. Later add separate private PostgreSQL, an app-scoped instance profile grant to Secrets Manager, DB roles, snapshot/restore evidence and the required handoff. Keep traffic and deployment permissions scoped to the target resources.
