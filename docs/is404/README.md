# IS 404 infrastructure handoff

The IS 404 deliverable for the SR&C site, kept with the code so the customer can always find it.
The formatted version is [`IS404-Infrastructure-Handoff.pdf`](IS404-Infrastructure-Handoff.pdf) (10 pages).
This page has the same content as text, plus the files the PDF quotes.

**Team:** BYU INTEX Fall 2026, Section 3, Group 5 · **Evidence checked against AWS:** December 3, 2026

| Item | Value |
|---|---|
| Live website (custom DNS) | <https://solomonrise.3-05.is404.net/> |
| Merged pull request from a feature branch into `main` | <https://github.com/IS-Junior-Core-3-5/Intex/pull/54> (`feature/forgot-password`; earlier: [#41](https://github.com/IS-Junior-Core-3-5/Intex/pull/41), [#21](https://github.com/IS-Junior-Core-3-5/Intex/pull/21)) |
| Elastic Beanstalk | Application `srca-intex`, environment `srca-intex-team` (ID `e-tzds7mkyre`), us-east-1 |
| Database | RDS PostgreSQL 17.12 `srca-intex-production`, db.t4g.micro, Single-AZ (us-east-1b) |
| VPC | `vpc-0daca5eaa06371088`, `10.20.0.0/16` (does not overlap the `10.10.0.0/16` lab range) |

## Files in this folder

| File | What it is |
|---|---|
| [`IS404-Infrastructure-Handoff.pdf`](IS404-Infrastructure-Handoff.pdf) | The submitted PDF |
| [`beanstalk-saved-config.yml`](beanstalk-saved-config.yml) | Full text of the Beanstalk saved configuration `is404-handoff-20261202` |
| [`../../tools/devops/production/vpc.yml`](../../tools/devops/production/vpc.yml) | Extra credit: CloudFormation template for the VPC (subnets, route tables, internet gateway, security groups). Passes `cfn-lint` |
| [`architecture-diagram.png`](architecture-diagram.png) | Labeled architecture diagram |
| [`rds-databases.jpeg`](rds-databases.jpeg) | RDS console: DB identifier, status, role, engine, Region & AZ |
| [`restore-drill-rds.png`](restore-drill-rds.png) | RDS console during the December 3 restore drill |

## Why SR&C can trust this deployment

Visitors connect over HTTPS, and PostgreSQL runs in private subnets that only the application can reach.
The load balancer checks application and database health every 15 seconds, and RDS keeps seven days of
automated backups; a restore was tested on December 3, 2026. Every merge to `main` runs the test suite in
GitHub first; only a passing build is deployed, and if the new version fails its health check the pipeline
rolls back to the last working version automatically.

## Security features

- **Encrypted connections.** ACM ends public TLS at the load balancer; HTTP on port 80 is redirected (301) to HTTPS. Node validates the RDS certificate for its PostgreSQL connection.
- **Restricted network access.** The app security group accepts HTTP only from the load balancer. PostgreSQL accepts TCP 5432 only from the app's database-client security group. RDS is not publicly accessible and is encrypted at rest.
- **Scoped credentials.** Beanstalk injects the database username, password and session secret from Secrets Manager. EC2 requires IMDSv2. Email (SES) and AI (Bedrock) use the instance role, so no API keys are stored. GitHub deploys through a short-lived OIDC role, with no long-lived AWS keys.
- **Staff sign-in.** Password plus a one-time code by email, admin and editor roles, an audit log, and one-time password-reset links.
- **Least-privilege database login.** The app connects as `srca_app`, which cannot change tables or edit the audit log.

## Reliability features

- **Continuous health checks.** The target group calls `/health` every 15 seconds and expects HTTP 200. Deploys that fail health checks roll back automatically.
- **Backups.** Automated daily backups with point-in-time recovery inside a 7-day window, deletion protection, and manual snapshots before each schema migration.
- **Restore tested.** On December 3, 2026 a point-in-time restore to a new private instance was ready in about 10.5 minutes, inside the 4-hour recovery time objective. Record: [`../backups.md`](../backups.md#restore-drill-record).
- **Recovery scope.** RDS is Single-AZ, so a zone failure means a restore, not an automatic failover.

## Scalability features

- **Two-zone web tier.** The internet-facing ALB and the EC2 Auto Scaling group span us-east-1a and us-east-1b. One t3.small instance runs; the configured range is one to two.
- **Shared PostgreSQL sessions.** Sessions live in the database, so either instance can serve a signed-in staff member.
- **Room to grow the database.** The RDS instance class and storage can be raised in place; the DB subnet group already spans two zones, so Multi-AZ can be turned on later.

## Architecture

![SR&C AWS architecture](architecture-diagram.png)

| Zone | Public subnet | Private subnet |
|---|---|---|
| us-east-1a | `srca-intex-public-a` `10.20.0.0/24`: ALB node, app instance | `srca-intex-db-private-a` `10.20.10.0/24`: RDS subnet group member (no instance) |
| us-east-1b | `srca-intex-public-b` `10.20.1.0/24`: ALB node, second app instance when scaling | `srca-intex-db-private-b` `10.20.11.0/24`: RDS PostgreSQL `srca-intex-production` |

**Traffic flow.** Users resolve the custom DNS name (Cloudflare CNAME) and reach the Application Load
Balancer through the internet gateway. The ALB redirects HTTP to HTTPS, ends TLS with the ACM certificate,
and forwards requests to nginx and Node.js on the Elastic Beanstalk instances. Node reaches the private RDS
endpoint on TCP 5432 over verified TLS, using credentials Beanstalk pulls from Secrets Manager. The database
security group allows this traffic only from the application security group. The app sends email through
Amazon SES and calls Amazon Bedrock over HTTPS using its instance role. GitHub Actions deploys tested builds
to Beanstalk through a short-lived OIDC role. Both private subnets have local VPC routes only (no NAT gateway).

## Checking health and troubleshooting

1. Open the public homepage and <https://solomonrise.3-05.is404.net/health>. It should return HTTP 200 with `{"status":"ok","database":"rds"}` (it runs `SELECT 1`).
2. Open the Beanstalk environment in N. Virginia. Confirm **Ready / Green**, a healthy target, and a version label `git-<commit>` that matches the latest commit on `main`.
3. **HTTP 502:** read Beanstalk **Events** and request the tail logs. Start with `web.stdout.log` and the nginx error log; check that the app starts on port 8080. **503 from `/health`:** check RDS status, the TCP 5432 security group rule, TLS trust and the Secrets Manager references.
4. **Deploys:** merging to `main` runs tests in GitHub Actions, registers `git-<commit>` in Beanstalk and deploys it. If health checks fail, the workflow redeploys the previous version. To roll back by hand, open **Application versions**, deploy the previous version, then repeat steps 1 and 2.
5. **Database:** take a manual snapshot before any migration in `db/migrations`. To recover, restore to a separate RDS instance and verify the data before changing the app endpoint. Never run `db/schema.sql` against existing production data.

More operator tasks: [`../runbook.md`](../runbook.md).

## PostgreSQL roles and grants

- **`postgres`**: RDS master user and schema owner, used for maintenance and migrations, with RDS-managed administrative privileges. The application never uses it.
- **`srca_app`**: LOGIN. CONNECT on database `srca`; USAGE on schema `public`; SELECT, INSERT, UPDATE and DELETE on existing public tables, with UPDATE and DELETE **revoked on `audit_log`**; USAGE and SELECT on existing public sequences. Default privileges give SELECT, INSERT, UPDATE and DELETE on future public tables created by the grantor.
- **`srca_readonly`**: NOLOGIN in the production bootstrap. CONNECT on `srca`, USAGE on `public`, SELECT on existing public tables, and default SELECT on future public tables. No sequence grant.

Source: [`../../db/roles.sql`](../../db/roles.sql). Tables added by migrations 001–004 were created by the master
user, so the default grants apply to them. App-level roles (admin, editor) are separate from these database roles.

## Monthly cost estimate

On-demand us-east-1 rates, before credits and taxes, for 730 hours and low traffic.

- **One application instance:** about **$59–$70 per month**
- **Two instances all month:** about **$79–$90 per month**

| Resource | Assumption | USD per month |
|---|---|---|
| EC2 t3.small (Linux) | 730 h × $0.0208 | $15.18 |
| EC2 root disk | 10 GiB gp3 × $0.08 | $0.80 |
| Application Load Balancer | 730 h × $0.0225 | $16.43 |
| ALB usage | 0–1 average LCU × 730 h × $0.008 | $0–$5.84 |
| Public IPv4 | 3 addresses × 730 h × $0.005 | $10.95 |
| RDS PostgreSQL compute | db.t4g.micro, Single-AZ, 730 h × $0.016 | $11.68 |
| RDS gp3 storage | 20 GiB × $0.115 | $2.30 |
| Secrets Manager | 4 secrets × $0.40 | $1.60 |
| SES email | Under 1,000 emails × $0.10 per 1,000 | $0–$0.10 |
| Bedrock (Nova Micro) | Inquiry triage and draft replies; a few hundred short requests | $0–$0.50 |
| Variable usage allowance | S3 app versions, requests, light logs and transfer | $0–$5.00 |

**Assumptions.** The three public IPv4 addresses (checked in AWS) are one EC2 address and one ALB address per
enabled zone; a second instance adds compute, disk and one more address. Backups stay inside the included RDS
backup allocation; no excess T3 CPU credits; low cross-AZ traffic; the existing course DNS; no NAT gateway
(none exists). Beanstalk, the standard ACM certificate and GitHub Actions free minutes have no separate charge.
Each merge adds one small application version to S3; Beanstalk's version lifecycle rule keeps this near zero.
Service-by-service detail: [`../running-costs.md`](../running-costs.md).

## AWS evidence

**RDS databases page** (DB identifier, status, role, engine, Region & AZ):

![RDS console](rds-databases.jpeg)

**CloudShell output** for `vpc-0daca5eaa06371088` in us-east-1:

```
aws ec2 describe-subnets --filters "Name=vpc-id,Values=$VPC_ID" \
  --query "Subnets[*].{Name:Tags[?Key=='Name']|[0].Value,SubnetId:SubnetId,AZ:AvailabilityZone,CIDR:CidrBlock,State:State}" --output table

|     AZ     |     CIDR      |          Name           |   State   |         SubnetId          |
|  us-east-1a| 10.20.10.0/24 | srca-intex-db-private-a | available | subnet-0fb26a93af836610b  |
|  us-east-1a| 10.20.0.0/24  | srca-intex-public-a     | available | subnet-0ea3699866bddef80  |
|  us-east-1b| 10.20.11.0/24 | srca-intex-db-private-b | available | subnet-01bbb67903cc7cd94  |
|  us-east-1b| 10.20.1.0/24  | srca-intex-public-b     | available | subnet-0155cc4c05285ee2a  |

aws ec2 describe-vpcs --vpc-ids "$VPC_ID" --query '...' --output json
{
    "VpcId": "vpc-0daca5eaa06371088",
    "IsDefault": false,
    "PrimaryIPv4": "10.20.0.0/16",
    "AssociatedIPv4CIDRs": ["10.20.0.0/16"]
}
```

**Restore drill, December 3, 2026:**

![RDS console during the restore drill](restore-drill-rds.png)

## Extra credit: VPC as code

[`tools/devops/production/vpc.yml`](../../tools/devops/production/vpc.yml) recreates the VPC foundation in another
AWS account: the VPC, internet gateway, two public subnets with a public route table, two private database
subnets with a local-only route table, and the load balancer, application and database security groups. It
takes two parameters (two different Availability Zones). The database and the resources Beanstalk creates
itself are not included.

```bash
aws cloudformation deploy --template-file tools/devops/production/vpc.yml --stack-name srca-vpc \
  --parameter-overrides AvailabilityZoneA=us-east-1a AvailabilityZoneB=us-east-1b
```
