# Runbook: common technical tasks

Step-by-step fixes for whoever looks after the system. All AWS work is in **N. Virginia (us-east-1)**.

| Thing | Name |
|---|---|
| Website | https://solomonrise.3-05.is404.net |
| Health check | https://solomonrise.3-05.is404.net/health → `{"status":"ok","database":"rds"}` |
| Beanstalk app / environment | `srca-intex` / `srca-intex-team` |
| Database | RDS PostgreSQL `srca-intex-production`, database `srca` |
| Secrets | AWS Secrets Manager: `srca-intex/production/database-app`, `srca-intex/production/session` |
| Code | GitHub `IS-Junior-Core-3-5/Intex`, branch `main` |

## 1. Check that the site is healthy

1. Open the health check URL. You should see `"status":"ok"`.
2. In AWS, open **Elastic Beanstalk → srca-intex-team**. Health should be **Ok / Green**.
3. Optional, from a computer with the code: `npm run check:site -- https://solomonrise.3-05.is404.net --expect-rds`.

## 2. The site is down or shows an error

| Symptom | What to check |
|---|---|
| **502 Bad Gateway** | Beanstalk → **Events**, then **Logs → Request last 100 lines**. Read `web.stdout.log` and the nginx error log. Usually the app failed to start: a missing setting, or a bad release. Redeploy the last good version (task 4). |
| **503 from /health** | The app can't reach the database. Check RDS status is **Available**, the database security group still allows port 5432 from the app security group, and the Secrets Manager values are correct. |
| Sign-in codes don't arrive | Check `SMTP_*` settings in Beanstalk environment properties. If SES is in sandbox mode, it only sends to verified addresses. For texts, check `TWILIO_*` settings and the Twilio balance. |
| Emails go to spam | Check the SPF, DKIM and DMARC DNS records for the sending domain (task 7). |

## 3. Deploy an update

1. Merge the change into `main` on GitHub (through a pull request).
2. GitHub Actions tests it and registers it as a new **application version** in Beanstalk (the version label includes the commit).
3. **If the change adds a database migration** (a new file in `db/migrations/`), take an RDS snapshot and use the exact release checkout. Run it with the master user:
   `RDS_HOSTNAME=... RDS_USERNAME=postgres RDS_PASSWORD=... npm run db:migrate`
   Check for legacy Viewer accounts first. Migration 002 removes them, while retaining linked records and audit names.
4. In Beanstalk → **Application versions**, select the new version → **Deploy** → `srca-intex-team`.
5. Repeat task 1.

## 4. Roll back a bad release

Beanstalk → **Application versions** → select the previous working version → **Deploy**. Then repeat task 1.

## 5. Restore the database

1. RDS → **Automated backups** (or the database → **Actions → Restore to point in time**). Backups are kept 7 days.
2. Restore to a **new** database instance (never over the live one).
3. Connect and check the data (`npm run check:db` with the new host).
4. Only then point the app at it: change `RDS_HOSTNAME` in Beanstalk environment properties and apply.

## 6. Add, remove or reset a staff account

- **Normal way:** an admin uses **Users** in the staff site (approve, add, change role, turn off).
- **No admin can sign in:** from a computer with the code and database access:
  `npm run db:create-admin -- person@example.org "Full Name" admin`

## 7. Set up email so it doesn't land in spam

1. In SES, verify SR&C's sending domain. SES gives you DKIM records.
2. Add to the domain's DNS: the 3 DKIM CNAME records; an SPF TXT record that includes `amazonses.com`; a DMARC TXT record, e.g. `_dmarc` → `v=DMARC1; p=quarantine; rua=mailto:<admin email>`.
3. Request SES **production access** so it can email anyone.
4. Set `SMTP_HOST`, `SMTP_PORT` (587), `SMTP_USER`, `SMTP_PASS` and `MAIL_FROM` in Beanstalk environment properties (store the password in Secrets Manager).

## 8. Rotate a secret

1. Secrets Manager → change the value (for the database password, change it in RDS first).
2. Beanstalk → **Configuration → Apply** (or restart app servers) so the app picks up the new value.
3. Check task 1.

## 9. Turn AI features on or off

Set `AI_PROVIDER=bedrock` in Beanstalk to enable Nova Micro for first-reply wording and donor draft openings. The instance role needs `bedrock:InvokeModel` for `amazon.nova-micro-v1:0`. The site uses rules for triage and templates when the drafting provider is unavailable.

## 10. Monthly costs to watch

| Service | About |
|---|---|
| AWS (EC2, load balancer, RDS, IPs, Secrets Manager) | $59–$70/month with one app server; $79–$90 with two |
| Amazon SES email | About $0.10 per 1,000 emails |
| Twilio texts (optional) | A phone number plus a few cents per text (international texts cost more) |
| Anthropic AI (optional) | Under $1/month at current inquiry volume (about $0.001 per inquiry) |
| Domain name | About $10–$20/year for SR&C's own domain |
| OpenStreetMap map tiles, Open-Meteo weather | Free |

Check **AWS Billing → Bills** monthly. SR&C should own the AWS, GitHub, Twilio, Anthropic and domain accounts.
