# Handoff and readiness

This is the entry point for handing the SRCA system to the association. It says what is ready,
what is still open, who owns each account, and what must happen before sign-off.

**Source revision:** `main` · **Prepared:** 2 December 2026 · **Updated:** 3 December 2026 · **Prepared by:** INTEX Section 3, Group 5

> Status key: **Ready** = built and checked; **Partial** = built but a configuration or test is outstanding; **Open** = not done yet.

## System at a glance

| Item | Value |
|---|---|
| Live site | <https://solomonrise.3-05.is404.net> |
| Repository | <https://github.com/IS-Junior-Core-3-5/Intex> (`main`) |
| Public site | `/` |
| Staff site | `/admin` (Admin and Board roles; Field staff use only `/field`) |
| Field app (installable PWA) | `/field` |
| Native Android field app | `android/` (vertical slice) |
| Stack | Node.js 20+, Express 5, EJS, Knex, PostgreSQL (RDS) / PGlite locally |
| Hosting | AWS Elastic Beanstalk + RDS PostgreSQL, `us-east-1` |
| Health check | `/health` → `{"status":"ok","database":"rds"}` |

Architecture and data-flow diagrams: [architecture/README.md](architecture/README.md). AWS infrastructure handoff (IS 404): [is404/README.md](is404/README.md). Technical setup: [../README.md](../README.md).

## Handoff requirements

| Requirement | Status | Evidence / next action |
|---|---|---|
| **Build vs. buy** for CRM, site management and email | Ready | [build-vs-buy.md](build-vs-buy.md) compares build, configure and buy, recommends build/build/configure, and gives cost, maintainability and fit reasons |
| **Running costs** within SRCA's budget | Partial | [running-costs.md](running-costs.md) lists every paid service. Total is inside the documented $59–$70/month one-instance target. Confirm SRCA's written ceiling and transfer billing ownership |
| **Security**: HTTPS, role-based access, staff MFA, audit log, threat model | Partial | Controls are built. Verify SES production access and complete staff MFA delivery checks. See [Security controls](#security-controls) and [threat-model.md](threat-model.md). |
| **Backups**: daily automated, one restore tested before launch | Ready | Verified in AWS on 3 Dec: automated backups enabled (7 days) with daily snapshots. A point-in-time restore to a new private instance finished in about 10.5 minutes; the drill copy was then deleted. Row counts were not compared (no in-VPC shell). See [backups.md](backups.md#restore-drill-record) |
| **Privacy**: published policy, consent on every form, only needed data | Ready | Policy published at `/privacy` (updated 3 Dec 2026: date, AI tools, storage location, retention, security). Both public forms now require a consent checkbox and store nothing without it; photo and story consent is recorded per person. SRCA still needs to confirm the retention schedule. See [privacy.md](privacy.md) |
| **Accessibility**: WCAG 2.2 AA (alt text, contrast, keyboard, labels) | Partial | Implementation has alt text, high-contrast tokens, visible focus, labels, skip link and 44px+ targets; a full axe/Lighthouse and manual pass is still required. See [accessibility.md](accessibility.md) |
| **Email delivery**: SRCA domain, SPF/DKIM/DMARC | Partial | The course SES account has production access and delivers mail. The SRCA domain is registered, the registrant email is verified, and Route 53 serves the mail records. Public DNS delegation, SES verification, and controlled delivery evidence are pending. See [email-delivery.md](email-delivery.md). |
| **Handoff documents**: admin guide, technical README, runbook | Ready | [admin-guide.md](admin-guide.md), [../README.md](../README.md), [runbook.md](runbook.md), [developer-guide.md](developer-guide.md), [data-dictionary.md](data-dictionary.md), [api-reference.md](api-reference.md). This page and [docs/README.md](README.md) index them |
| **Staff acceptance test** without developer help | Open | Run [staff-acceptance-test.md](staff-acceptance-test.md): publish an update, approve a field entry, export the CRM. Record sign-off below |

## Security controls

| Control | How it works | Where |
|---|---|---|
| **HTTPS everywhere** | Production redirects HTTP → HTTPS; Helmet sets HSTS, CSP and security headers; the load balancer uses an ACM certificate | `index.js` (HTTPS redirect, Helmet), `scripts/check-site.js` |
| **Role-based access** | Server-side checks on every staff route. `admin` = everything, export, users, audit; `editor` (shown as **Board**) = records, review, publish; `field` (**Field staff**) = the field app and its sync API only. The read-only `viewer` role was removed in migration 002; migration 005 adds `field` and clears staff phone numbers | `src/auth.js`, `routes/admin.js`, `db/migrations/005-field-staff-role.sql` |
| **Staff MFA** | Password + 6-digit one-time code by email. Codes expire in 10 minutes, allow 5 tries, and are stored as keyed hashes. Sign-in is rate limited. Codes can't be delivered to `@byu.edu` addresses, so the sign-in and sign-up pages tell staff to use a personal email | `src/auth.js`, `routes/admin.js`, `routes/field-api.js` |
| **Forgot password** | Staff request a reset link by email. The page answers the same way for any email (no account discovery). The link is signed with the server secret and the current password hash, expires in 30 minutes and works once. A reset signs the account out everywhere, voids unused sign-in codes, is audit-logged and sends a "password changed" email. Sign-in still needs the email code afterwards | `routes/password-reset.js`, `scripts/test-password-reset.js` |
| **Audit log** | Records sign-in, approvals, edits, publishes, exports and role changes. The app database role can insert but **cannot update or delete** audit rows | `src/helpers.js`, `db/roles.sql`, `routes/admin.js`, `scripts/check-db.js` |
| **Session safety** | Sessions stored in PostgreSQL, `httpOnly` + `secure` in production + `sameSite=lax`; session ID regenerated on sign-in; CSRF token on every staff form | `index.js`, `src/helpers.js` |
| **Injection and XSS** | All SQL goes through Knex bindings; EJS escapes output; a strict Content Security Policy blocks inline scripts | `src/db.js`, `index.js`, `views/` |
| **Least privilege** | The app connects as `srca_app` (no schema changes, no audit edits); secrets live in AWS Secrets Manager, never in the repo | `db/roles.sql`, `tools/devops/production/database.yml` |
| **Abuse limits** | Inquiry form 5 per 15 minutes per IP; sign-in 10 per 15 minutes; sign-up 5 per hour; password-reset requests 5 per 15 minutes; honeypot and spam keyword rules | `routes/public.js`, `routes/admin.js`, `src/ai.js` |

Full threat analysis and remaining risks: [threat-model.md](threat-model.md).

## Backups and recovery

- **Configured in the database template:** automated backups retained **7 days**, point-in-time restore, deletion protection, storage encryption, final snapshot on delete.
- **Recovery targets** (from the PRD): **RTO 4 hours**, **RPO 24 hours**.
- **Limitation:** the production database template is **single-AZ** (`MultiAZ: false`).
- **Verified in AWS (3 Dec 2026):** automated backups *Enabled (7 days)*, backup window 10:05–10:35 UTC, daily automated snapshots, and manual snapshots before each migration.
- **Restore drill done (3 Dec 2026):** point-in-time restore of `srca-intex-production` (restore point 19:32:01 UTC) to the private instance `srca-intex-restore-drill-20261203`. It was *Available* after about **10.5 minutes**, inside the 4-hour RTO; the drill copy was then deleted. See [backups.md](backups.md#restore-drill-record).
- **Not yet done:** comparing row counts on the restored copy. The VPC has no NAT gateway or VPC endpoints, and the app servers have no SSM access, so there was no shell inside the VPC to run `npm run check:db`.

## Privacy summary

- A public privacy policy is live at `/privacy`.
- Partnership inquiries require an explicit consent checkbox; newsletter is a separate opt-in.
- Photos and stories are published only with recorded consent; children require a guardian's consent; withdrawal removes linked public content.
- The AI service receives only locally derived inquiry categories and standard reply text — never the message, contact details, beneficiary details or photos.
- The general Contact form now requires a consent checkbox as well, and stores nothing without it.
- The policy explains the AI tools (Amazon Bedrock receives categories only, staff approve everything), where data is stored (AWS, N. Virginia), how long it is kept, and how it is protected. See [privacy.md](privacy.md).

## Accessibility summary

Target: **WCAG 2.2 AA**. The implementation already includes alt text, semantic headings/labels/fieldsets, a skip link, visible 3px focus outlines, 44–48px controls, accessible error summaries, reduced-motion support and numeric one-time-code autofill. Contrast ratios for the main colour pairs are 7.28:1 to 13:1. A formal audit is still open. See [accessibility.md](accessibility.md).

## Email summary

The live environment uses SES API sending through the Beanstalk instance role in
`us-east-1`. Existing Gmail messages show the course sender
`no-reply@solomonrise.3-05.is404.net`, aligned DKIM, and SPF passing for `amazonses.com`.
Authoritative DNS shows no custom MAIL FROM records at the checked bounce name and no DMARC
record for the course sender or its parents. Gmail showed staff notices in Inbox and a
verification message in Spam. AWS confirms SES production access and sending are enabled in
the course account. The Beanstalk role allows SES API sends from identities in that account.

Get Involved sends a visitor acknowledgment and conditionally notifies its assigned
staff owner. General Contact emails the configured staff inbox. Confirm whether General
Contact also needs a visitor acknowledgment. The registered sending domain is
`solomonriseandcare-sb.org`. The INTEX custodian will run
registration and DNS in their AWS account during setup and transfer both to SRCA at handoff.
Sign-off requires verified SES settings and approved test deliveries through the relevant
application paths. [Email setup and evidence](email-delivery.md)

## Ownership and accounts

SRCA must own every account and domain before sign-off. The current deployment uses course infrastructure, so this is an action, not an assumption.

| Account / asset | Current state | Action before sign-off |
|---|---|---|
| AWS account | Deployed in account `305740358700` (course account, per `.github/workflows/verify.yml`) | Create or transfer to an SRCA-owned AWS account; move Beanstalk, RDS, Secrets Manager, SES; update IAM/OIDC role ARNs and billing |
| Domain and DNS | The website and current sender use the course subdomain. `solomonriseandcare-sb.org` is registered in the interim custodian's account and its registrant email is verified. | Confirm public delegation and sender verification, then transfer registration and DNS to SRCA at handoff. [Domain registration and handoff](email-delivery.md#register-and-hand-off-the-domain) |
| GitHub | `IS-Junior-Core-3-5/Intex` (course org) | Transfer the repository to an SRCA-owned org or account; enable 2FA for owners |
| Amazon SES | The course AWS account has SES production access. The Beanstalk role has permission to send through the SES API. | Verify the SRCA domain in course SES and configure its custom MAIL FROM before cutover. Verify production access again when moving SES to SRCA's AWS account. |
| Anthropic (optional AI) | Optional | Create under SRCA if AI triage is enabled; remove the key to disable AI |
| Google Fonts / OpenStreetMap / Open-Meteo | Not used at runtime / free, no account | No action; fonts are self-hosted, map tiles and weather are free services |

Detailed cost and ownership notes: [running-costs.md](running-costs.md).

## Open items before sign-off

| # | Item | Owner | Evidence required |
|---|---|---|---|
| 1 | Register the SRCA sender and configure DKIM, custom MAIL FROM SPF/MX and DMARC | Dev team + SRCA | Verified DNS and SES settings, approved recipient headers with `spf=pass`, `dkim=pass` and `dmarc=pass`, and Inbox or Spam placement for each tested path |
| 2 | Enable MFA end to end for every staff account | SRCA | Each staff member signs in with password + code |
| 3 | ~~Run one RDS restore drill and record the result~~ Done 3 Dec 2026 (about 10.5 min). Remaining: compare row counts from an in-VPC shell at the next drill | Dev team | Record in [backups.md](backups.md#restore-drill-record) |
| 4 | ~~Add a consent checkbox to the Contact form and update the privacy policy~~ Done 3 Dec 2026. Remaining: SRCA confirms the retention schedule in the policy | SRCA | Written confirmation |
| 5 | Run axe/Lighthouse plus manual keyboard and screen-reader checks; fix findings | Dev team | Audit report and retest |
| 6 | Complete the three staff acceptance tasks without developer help | SRCA staff | Signed record in [staff-acceptance-test.md](staff-acceptance-test.md) |
| 7 | Transfer accounts, domain and billing to SRCA; rotate the RDS master password; remove demo accounts | Both | Ownership confirmed in writing; old credentials revoked |
| 8 | Confirm SRCA's monthly budget ceiling in writing | SRCA | Ceiling recorded; costs table re-checked against it |
| 9 | Decide whether to add AWS WAF (optional, about $5+/month) | SRCA | Decision recorded in [threat-model.md](threat-model.md) |

## Sign-off

Sign-off means the open items above are closed or explicitly accepted, and the three staff tasks have passed.

| Role | Name | Decision | Date | Notes |
|---|---|---|---|---|
| SRCA executive / director | | Approve / accept risks | | |
| SRCA admin user | | Acceptance test passed | | |
| Incoming technical maintainer | | Runbook and restore drill reviewed | | |
| INTEX team lead | | Handoff complete | | |

Attach: restore-drill record (done: [backups.md](backups.md#restore-drill-record)), email authentication headers, accessibility audit, and the signed acceptance-test sheet.
