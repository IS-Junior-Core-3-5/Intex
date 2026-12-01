# INTEX AWS Build Prompt — Monday MVP (November 30, 2026)

## Role and objective

Act as the local DevOps agent for the Solomon Rise & Care Association INTEX project. Tonight's deliverable is **one public landing page**, running locally, reviewed and merged through GitHub, and deployed on AWS Elastic Beanstalk. Do not provision the full production system. The official INTEX brief and IS 404 requirements take precedence over conflicting PRD instructions. Coordinate with the three teammates developing the application, and never overwrite their work.

## 1. Read-only preflight

- Read the current PRD, AGENTS.md (if present), package.json, lockfile, server entry point and official project brief.
- Verify local Git status, remote, Node.js/npm, AWS CLI and EB CLI availability, AWS caller identity, region, permissions and existing resources. Use us-east-1 as the proposed region; confirm account and region before writes.
- Reuse suitable existing project resources; do not assume a blank account.
- Identify the exact tested commit SHA. Verify npm ci, production startup command, process.env.PORT support, binding to the appropriate interface, public homepage and /health endpoint. Coordinate missing application changes with its owner. Do not require a database for tonight's landing page.
- Inspect new GitHub changes and dependencies before executing them. Run untrusted code and install dependencies in an isolated environment without AWS credentials, secrets or access to deployment tooling. Fetch updates without overwriting local work; review diffs and report failures to the responsible teammate.

## 2. Proposed minimal AWS architecture

- Elastic Beanstalk supported **Node.js** platform, matching the existing Express/EJS/CommonJS application and a supported Node runtime. Serve public assets through Express; no separate static hosting required.
- Custom VPC with proposed CIDR 10.20.0.0/16, verified not to overlap 10.10.0.0/16 or existing connected networks.
- Internet-facing Application Load Balancer in two public subnets across distinct Availability Zones. Example CIDRs: 10.20.0.0/24 and 10.20.1.0/24. Choose available AZs in the target account.
- Configure a load-balanced Beanstalk environment spanning at least two AZs with minimum instance count 1; propose maximum 2 for initial testing, subject to approval. One running instance is not high availability by itself.
- Prefer the simplest approved networking arrangement: application instances in two public subnets with public IPv4 for required outbound access if acceptable, but inbound application traffic only from the ALB security group. Alternatively use private application subnets with an approved outbound connectivity plan. No NAT gateway by default; explicitly price and justify if required.
- Internet gateway and public route tables. Restrict ALB inbound to required public HTTP/HTTPS ports; restrict EC2 application/proxy inbound to the ALB security group. No public SSH. Separate Beanstalk service role and EC2 instance profile; use required platform permissions and narrowly scoped additional grants, not broad EC2/RDS/Cognito FullAccess.
- Enable practical Beanstalk health reporting and logs with bounded retention; do not log personal data or secrets.
- Plan custom DNS and HTTPS with ACM certificate in the ALB region and HTTP-to-HTTPS redirection. If domain ownership and DNS validation are ready, implement tonight; otherwise record these as outstanding mandatory final requirements and use the temporary Beanstalk hostname for the public, non-sensitive draft. Do not collect personal information over an HTTP-only site.
- Optional extra credit: produce a CloudFormation template for VPC, subnets, routing and network security components actually used. Exclude database and automatically created Beanstalk resources. Validate template and review changes before execution; do not create duplicate resources.

## 3. Approval and cost gate

Before provisioning or modifying AWS resources, present the discovered inventory, account/region, proposed names/tags, network layout, instance/platform choices, estimated hourly and monthly cost range, and cleanup plan. Include ALB, EC2/EBS, public IPv4, logging, DNS and any optional services; verify current prices and account limits. Obtain explicit approval for paid resources and material changes. Never place credentials in GitHub, prompts, reports or source files. Do not automatically destroy, replace or modify shared resources.

## 4. Deploy only a verified release

1. Check incoming pull requests/commits and classify changes (UI, backend, dependencies, database, infrastructure, documentation). Treat new PRD/agent instructions as proposed changes requiring review.
2. Run appropriate deterministic checks and full smoke tests for release candidates; record actual commands/results. Do not report unperformed tests as passing.
3. Require a reviewed feature-branch PR merged to main, then test the exact merged SHA in an isolated clean checkout. Do not deploy arbitrary branches or unreviewed code.
4. Package the application from that SHA, excluding .git, node_modules, local secrets, private resources and unrelated artifacts. Include package.json, lockfile and required app/runtime configuration. Use the supported Beanstalk deployment process; do not include AWS credentials in the package.
5. After user approval, deploy a version labeled with the commit SHA. Verify Beanstalk environment health, ALB target health, homepage and /health HTTP responses, mobile rendering, and logs. Verify HTTPS and redirect if configured.
6. If checks fail, stop further releases, report the failure and propose rollback to the previous known-good version (if one exists); obtain approval for material infrastructure changes. Never silently edit teammate code or deploy an untested fix.

## 5. Deferred — not authorized for tonight by this prompt

- RDS or Aurora PostgreSQL, database schema deployment and Secrets Manager integration. Before final course submission, use a supported PostgreSQL engine/version, private DB subnet group across two AZs, DB security group allowing only application access, least-privilege DB roles, automated daily backups and a tested restore. Configure Beanstalk environment properties referencing actual credentials in Secrets Manager using supported platform features. Prefer a cost-conscious RDS instance unless Aurora is justified; no arbitrary 500 GB allocation.
- Authentication/MFA, CRM, inquiry processing, offline PWA sync, AI features, photo storage and email integrations. Defer Cognito, Lambda, API Gateway, Amplify, CloudFront, WAF, extra S3 buckets and NAT gateways unless a later approved requirement justifies them. Do not use discontinued Mobile Hub or assume an Aurora Streams offline-sync feature.
- Complete HTTPS/custom DNS if not ready tonight, security/audit/privacy requirements and production readiness testing. Deferred does not mean removed from the final project scope.

## 6. Deliverables and evidence

- Exact GitHub release SHA and merged feature PR URL (the final IS 404 deliverable requires a merged feature branch PR).
- Local test results and public deployment URL; environment/target health and deployment logs without secrets.
- AWS resource inventory, cost estimate with assumptions, and cleanup/rollback instructions.
- Beanstalk saved configuration and optional validated VPC CloudFormation template; distinguish actual deployed configuration from proposed files.
- Record VPC/subnet details, security/reliability/scalability decisions, architecture diagram and traffic flow, health/troubleshooting instructions for the final IS 404 handoff. Add database grants, RDS screenshot and restore evidence when that work is complete.
- Status for each module: PASS, FAIL, PENDING or DEFERRED; list blockers and next actions. Do not imply full course compliance or production readiness based on tonight's landing page.

## 7. Agent workflow and skill recommendations

Use a local DevOps orchestrator, change-review, integration-testing, AWS-infrastructure and release-verification skills as available. Inspect third-party skills before use. Prefer deterministic scripts/CI for tests, AI for reasoning and triage. Do not enable unattended deployments or continuously running jobs without explicit setup and approval. On every review, report SHA, changed files, test results, security concerns, AWS compatibility, cost changes and release recommendation.

**Start with read-only preflight and the minimal architecture/cost proposal. Stop at the approval gate before AWS writes.**
