# Running costs

Every paid service in the SRCA system, with an estimated monthly cost. Figures are US dollars,
`us-east-1`, on-demand pricing, rounded, and were checked on **2 December 2026**. AWS and vendor
prices change: confirm in **AWS Billing → Bills** and on the vendor's pricing page before sign-off.

The estimate assumes the deployment in this repository: one Beanstalk app server, one
`db.t4g.micro` RDS instance, 20 GB storage, 7-day backups and low website traffic.

## Monthly costs

| Service | What it is for | Configuration | Estimated monthly |
|---|---|---|---|
| Amazon EC2 | Runs the Node.js app under Elastic Beanstalk | 1 × `t4g.small`, on-demand | $12–$15 |
| Amazon EBS | App server root volume | 10 GB gp3 | $1 |
| Elastic Load Balancer | Public HTTPS endpoint and health checks | Application Load Balancer, 2 AZs | $18–$22 |
| Public IPv4 | Load balancer and app server addresses | 3 addresses | $7–$11 |
| Amazon RDS | PostgreSQL database | `db.t4g.micro`, 20 GB gp3, single-AZ | $12–$15 |
| RDS storage and backups | gp3 storage plus 7-day automated backups | 20 GB; backup ≤ database size | $2–$4 |
| AWS Secrets Manager | Database and session secrets | 2 secrets | $1 |
| Amazon CloudWatch | Logs and basic metrics | Low volume, 30-day retention | $1–$3 |
| Amazon SES | Sign-in codes, auto-replies, notifications | Pay per 1,000 emails | <$0.01 |
| **Baseline total** | | **One app server** | **≈ $59–$70** |
| Second EC2 + extra load-balancer capacity | Higher availability | Two app servers | **≈ $79–$90** |
| Twilio (optional) | SMS sign-in codes | Number + per-message fees | ≈ $1–$2 + messages |
| Anthropic (optional) | AI inquiry triage and draft replies | Per inquiry | <$1 |
| Domain name | SRCA's public address | Annual registration, ~$10–$20/year | ≈ $1–$2 |
| **Total with optional services** | | **One app server, email codes** | **≈ $61–$73** |

Notes:

- The **baseline** matches the $59–$70/month figure in [runbook.md](runbook.md#10-monthly-costs-to-watch).
  Two app servers match its $79–$90/month figure.
- SES is effectively free at SRCA's volume; the free tier covers 3,000 message charges per month
  for the first 12 months, then $0.10 per 1,000 emails.
- Twilio's number rental and per-message price vary by country. Email codes avoid this cost entirely.
- The domain and TLS certificate are the only costs that are not purely AWS; ACM certificates are free.
- Excluded: staff time, developer maintenance, taxes, and unusual data-transfer spikes.

## Budget position

The repository does **not** contain a signed dollar ceiling from SRCA. The system was sized to the
documented one-instance target of **$59–$70/month**, and the baseline above stays inside that range.
Before sign-off, SRCA should record the ceiling it is approving in [handoff.md](handoff.md#sign-off).

If the ceiling is lower, these are the levers, in order:

1. Keep **one** app server (saves about $14/month).
2. Use **email codes only** and skip Twilio (saves about $1–$2/month plus messages).
3. Leave AI triage off (saves under $1/month; keyword rules still work).
4. Reduce CloudWatch log retention.
5. Do **not** add AWS WAF (saves about $5+/month, at the cost of less flood protection).

If the ceiling allows more, the first upgrade should be **Multi-AZ RDS** (roughly doubles the
database line) for faster recovery, then a second app server.

## Annual view

| Plan | Monthly | Annual (approx.) |
|---|---|---|
| Baseline, one app server | $59–$70 | $708–$840 |
| Baseline + optional services | $61–$73 | $732–$876 |
| Two app servers | $79–$90 | $948–$1,080 |

## Account ownership

SRCA must own and pay for every account. The current deployment sits in course infrastructure.

| Account / asset | Current state | Handoff action |
|---|---|---|
| AWS | Account `305740358700`, referenced by the deploy workflow | Transfer or recreate in an SRCA-owned AWS account; move Beanstalk, RDS, Secrets Manager, SES, CloudWatch; update OIDC role ARNs |
| Domain / DNS | Course subdomain `3-05.is404.net` | Register or transfer an SRCA domain; add ACM certificate, Route 53 records; update `MAIL_FROM` |
| GitHub | `IS-Junior-Core-3-5/Intex` | Transfer to an SRCA-owned organization; enable 2FA and branch protection |
| Amazon SES | In the AWS account | Verify the SRCA domain and request production access |
| Twilio | Not created | Create under SRCA only if SMS codes are required |
| Anthropic | Not created | Create under SRCA only if AI features are enabled |
| Billing | Course account | Add the SRCA payment method and budget alerts (for example at 50%, 80% and 100% of the agreed ceiling) |

## Cost controls

- Turn on **AWS Budgets** alerts for the agreed monthly ceiling.
- Keep the load balancer and RDS in the same region (`us-east-1`); cross-region traffic is billable.
- Store photos as resized JPEGs (the field app caps them at 1280px) so database storage stays small.
- Review **AWS Billing → Bills** monthly, and after any traffic spike.
- Delete unused preview environments, snapshots and old Beanstalk application versions.
- No NAT Gateway is required (a large fixed monthly cost) because the app runs in public subnets behind the load balancer and the database is private.
