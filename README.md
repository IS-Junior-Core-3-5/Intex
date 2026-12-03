# Solomon Rise & Care (SRCA) website

BYU INTEX Fall 2026 · Section 3, Group 5 · built for the Solomon Rise & Care Association, a non-profit in the Solomon Islands.

**[Live site](https://solomonrise.3-05.is404.net/)** ·
**[AI disclosure](docs/ai-disclosure.md)** ·
**[All documentation](docs/README.md)** ·
**[Handoff to SRCA](docs/handoff.md)** ·
[Trello](https://trello.com/b/Mx27rQ4D/intex) ·
[FigJam](https://www.figma.com/board/Yx5aFXlEKdau12bfBdq7nD)

| Team | Role |
|---|---|
| Jason Marks | Product Owner, developer |
| Brinley Gregory | Scrum Master, developer |
| Andrew Gardner | Developer |
| Jack Mair | Developer |

## Contents

1. [For graders: where each requirement is](#for-graders-where-each-requirement-is)
2. [What this is](#what-this-is)
3. [Run it on your laptop](#run-it-on-your-laptop-2-minutes)
4. [Folder map](#folder-map-where-to-change-things)
5. [Deploy to AWS](#deploy-to-aws-elastic-beanstalk--rds) and [check a deployment](#checking-a-deployment)
6. [Requirements status](#requirements-status) (done, partial, not yet)
7. [AI features](#ai-features) (how the website itself uses AI)
8. [Testing](#testing)
9. [Handoff documents](#handoff)

## For graders: where each requirement is

**Signing in:** use the grader login you were given. It is an admin account and goes straight in, with no emailed code.
After signing in, **Overview** (the first link in the staff menu) shows the staff metrics and the external API.

### INTEX brief (client requirements)

| Requirement | Where |
|---|---|
| Finished website | <https://solomonrise.3-05.is404.net/> |
| **AI disclosure statement** | [`docs/ai-disclosure.md`](docs/ai-disclosure.md) |
| AI features: service, data sent, cost, outage behavior, accuracy test (40 inquiries) | [AI features](#ai-features) below |
| Build vs. buy | [`docs/build-vs-buy.md`](docs/build-vs-buy.md) |
| Running costs | [`docs/running-costs.md`](docs/running-costs.md) |
| Security and threat model | [`docs/threat-model.md`](docs/threat-model.md) |
| Backups and tested restore | [`docs/backups.md`](docs/backups.md) |
| Privacy policy | [Published policy](https://solomonrise.3-05.is404.net/privacy), [`docs/privacy.md`](docs/privacy.md) |
| Accessibility (WCAG 2.2 AA) | [`docs/accessibility.md`](docs/accessibility.md) |
| Email delivery (SPF, DKIM, DMARC) | [`docs/email-delivery.md`](docs/email-delivery.md) |
| Handoff: admin guide, technical README, runbook | [`docs/admin-guide.md`](docs/admin-guide.md), this README, [`docs/runbook.md`](docs/runbook.md) |
| Staff sign-off test | [`docs/staff-acceptance-test.md`](docs/staff-acceptance-test.md) |
| Logo and brand files | [`branding/`](branding/) (download link at the [end of this README](#branding-handoff)) |

### IS 401: Project management and design

| Requirement | Where |
|---|---|
| FigJam board (daily sections, problem/solution matrix) | [FigJam](https://www.figma.com/board/Yx5aFXlEKdau12bfBdq7nD) |
| Trello backlog, burndown, time tracking | [Trello](https://trello.com/b/Mx27rQ4D/intex) |
| Architecture and data-flow diagrams | [`docs/architecture/`](docs/architecture/README.md) |

### IS 402: Database

| Requirement | Where |
|---|---|
| Normalization to 3NF, one step per tab, surrogate keys | [`docs/database/intex_database.xlsx`](docs/database/intex_database.xlsx) |
| ERD (fields, types, relationships, cardinality, optionality) | [`docs/database/erd.md`](docs/database/erd.md), [`intex_erd.png`](intex_erd.png) |
| SQL script that creates and populates the database | [`db/schema.sql`](db/schema.sql), [`db/seed.sql`](db/seed.sql), [`db/roles.sql`](db/roles.sql), [`db/migrations/`](db/migrations/) |
| Every table and column explained | [`docs/data-dictionary.md`](docs/data-dictionary.md) |

### IS 403: Business programming

Full guide with file locations: **[`docs/is403.md`](docs/is403.md)**.

| Requirement | Where |
|---|---|
| Professional public landing page | [`views/public/home.ejs`](views/public/home.ejs) |
| Login that controls access to staff features | [`routes/admin.js`](routes/admin.js), [`src/auth.js`](src/auth.js) |
| Meaningful metric for logged-in users | Overview page: [`views/admin/overview.ejs`](views/admin/overview.ejs) |
| Cookies | Session cookie in [`index.js`](index.js); CRM filter cookie in [`routes/admin.js`](routes/admin.js) |
| External API | Open-Meteo weather in [`src/services.js`](src/services.js) |
| Comments that explain decisions | Every source file starts with one |

### IS 404: Infrastructure

| Requirement | Where |
|---|---|
| Infrastructure handoff (PDF and text) | [`docs/is404/`](docs/is404/README.md) |
| Beanstalk saved configuration | [`docs/is404/beanstalk-saved-config.yml`](docs/is404/beanstalk-saved-config.yml) |
| Extra credit: VPC as CloudFormation | [`tools/devops/production/vpc.yml`](tools/devops/production/vpc.yml) |

---

## What this is

One Node.js app with three parts, styled with the "Woven" design (Design 2):

| Part | Address | Who uses it |
|---|---|---|
| Public site | `/` | Donors, funders, universities, businesses |
| Admin site | `/admin` | SRCA staff (sign in with email and password) |
| Field app (installable, works offline) | `/field` | Field staff on Android phones |

Stack: Node.js 20+, Express 5, EJS views, **Knex** for all database queries, PostgreSQL (AWS RDS in production). No front-end framework, so pages stay small on slow 3G.

A native **Android** field app (Kotlin + Jetpack Compose) lives in `android/`. It is an
offline-first companion to `/field`, uses the same staff accounts and the same
`/api/field` sync API, and stores entries in an encrypted local database. See
[`android/README.md`](android/README.md) for build instructions and its current scope.

## Run it on your laptop (2 minutes)

```bash
npm ci
npm start          # http://localhost:8080
npm test           # checks every public page loads
```

With no database settings, Knex uses an **in-memory PostgreSQL** (PGlite) loaded with `db/schema.sql` and `db/seed.sql`. Data resets every restart. Nothing else to install.

To keep local content edits across restarts, set `LOCAL_DB_DIR` before starting the app and use the same directory each time. In PowerShell, run `$env:LOCAL_DB_DIR = Join-Path $env:LOCALAPPDATA 'SRCA\local-db'` before `npm start`. This is a local database with demo records. The production database continues to use its RDS settings.

Open the **staff workspace → Site pages** to edit public copy. Save a draft and publish it from version history. An earlier version can be republished from the same history. **Content records** edits projects, business profiles, and university problem listings. Use **Field entries** to correct reported numbers and approve them for public results, and **Stories and consent** to manage story drafts and publishing.

The app adds missing site content sections to an existing database at startup when an active admin exists. Published copy already in the database is kept. Creating the first admin also adds those sections.

**Demo staff accounts** (password `ChangeMe!2026` for all; change before going live). Sign-in has two steps: the password, then a 6-digit code sent by email. Locally, with no email settings, the code page shows the code (test mode; never in production):

| Email | Role | Can do |
|---|---|---|
| admin@srca.org | admin | Everything, CSV export, users, audit log |
| editor@srca.org | Board (stored as `editor`) | Reply, update records, approve field entries, publish |
| field@srca.org | Field staff (`field`) | The field app only; every other staff page sends them back to `/field` |

## Folder map (where to change things)

```
index.js              App setup: security headers, sessions, HTTPS redirect, /health
routes/public.js      Public pages + the inquiry form (validation, spam checks, auto-reply)
routes/admin.js       Login, inbox (Lite CRM), field entry review, stories/consent, pages, users, audit
routes/content-records.js  Staff editors for projects, businesses, university problems
routes/field.js       Field app page
routes/field-api.js   Offline sync API (no duplicates, conflict handling)
src/db.js             Knex setup: `pg` driver for RDS, PGlite for local in-memory
src/auth.js           Passwords (bcrypt), 2-step codes, sign-up approval, role checks
src/ai.js             AI triage + draft replies (with rule-based fallback)
src/services.js       Email (Amazon SES) + weather API (Open-Meteo)
src/helpers.js        Audit log, CSRF protection, business-day math
views/                EJS templates (public/, admin/, field/, partials/)
public/css/site.css   All styles (design tokens at the top)
public/js/field.js    Field app: IndexedDB storage, photo resizing, sync
public/sw.js          Service worker (keeps the field app working offline)
db/schema.sql         Tables (3NF) + views that calculate public results
db/seed.sql           Sample data
db/roles.sql          Least-privilege database roles for RDS
android/              Native Android field app (Kotlin + Compose); see android/README.md
scripts/              db-setup.js (load schema on RDS), smoke-test.js (npm test),
                      create-admin.js, check-db.js, check-site.js (see "Checking a deployment")
.ebextensions/        Elastic Beanstalk settings (health check, NODE_ENV)
docs/architecture/    System architecture and data-flow diagrams (final FigJam exports)
docs/database/        Normalization workbook (UNF → 3NF → surrogate keys)
docs/README.md        Index of all documentation, by audience
docs/handoff.md       Handoff readiness, open items, ownership and sign-off
docs/developer-guide.md  Code layout, request lifecycle, common changes, debugging
docs/data-dictionary.md  Every table, column, relationship and view
docs/api-reference.md    Field sync API, impact-map API and photo endpoints
docs/admin-guide.md   How SR&C staff use the site (no coding)
docs/runbook.md       Common technical tasks: health, deploy, rollback, restore, email, secrets
docs/threat-model.md  What we protect, threats and controls
docs/build-vs-buy.md  CRM, site management and email: build, configure or buy
docs/running-costs.md Every paid service and the monthly estimate
docs/backups.md       Backup configuration and the restore drill
docs/email-delivery.md SES, SPF/DKIM/DMARC and delivery testing
docs/privacy.md       Data inventory, consent, retention and privacy gaps
docs/accessibility.md WCAG 2.2 AA evidence, gaps and the audit plan
docs/staff-acceptance-test.md  The three tasks staff complete before sign-off
docs/is404/           IS 404 infrastructure handoff (PDF + text), Beanstalk saved configuration, AWS evidence
docs/ai-disclosure.md How the team used AI tools while building the project
docs/is403.md         IS 403 requirements mapped to files (also in the submitted zip)
tools/devops/production/vpc.yml  VPC as CloudFormation (IS 404 extra credit)
docs/database/erd.md  ERD generated from schema.sql (24 tables), verified to match production RDS
intex_erd.png         Original ERD from Nov 30 (23 tables; superseded by docs/database/erd.md)
```

Diagrams (ERD, architecture, data flow): [docs/architecture](docs/architecture/).

**Common updates**
- Change page text staff can't edit yet: the matching file in `views/public/`.
- Add a page: add a route in `routes/public.js` and a view in `views/public/`, then a link in `views/partials/site-header.ejs`.
- Change colors or fonts: the `:root` block at the top of `public/css/site.css`.
- Change the database: edit `db/schema.sql` and `db/seed.sql`, then run `npm start` locally to check they load.

## Deploy to AWS (Elastic Beanstalk + RDS)

1. **RDS PostgreSQL** (db.t4g.micro is enough): private subnets in 2 AZs, security group that only allows the Beanstalk instances, automated daily backups on.
2. **Load the database** from CloudShell or a laptop that can reach RDS:
   `RDS_HOSTNAME=... RDS_USERNAME=postgres RDS_PASSWORD=... npm run db:setup`, then run `db/roles.sql` (replace its passwords with ones stored in Secrets Manager).
3. **Secrets Manager**: store `RDS_USERNAME` (`srca_app`), `RDS_PASSWORD` and a randomly generated `SESSION_SECRET` of at least 32 characters. Production requires these values and `RDS_HOSTNAME`.
4. **Beanstalk** (Node.js platform, load balanced, 2+ AZs, min 1 instance): add environment secrets that reference those Secrets Manager values, plus `RDS_HOSTNAME`. `.ebextensions/01-app.config` sets the health check to `/health`.
5. **HTTPS**: ACM certificate for the custom domain, HTTPS listener on the load balancer, Route 53 record. The app also redirects HTTP to HTTPS.
6. **Deploy**: `eb deploy` (or upload a zip of the repo without `node_modules`).
7. **Check**: `https://your-domain/health` returns `{"status":"ok","database":"rds"}`.

## Checking a deployment

Three scripts check that RDS and the live site are set up right. Each prints one line per check: **PASS** (fine), **FAIL** (broken; the line says what to fix) or **WARN** (works, but should be fixed before launch). The last line counts them, and the script exits with code 1 if anything failed.

Do these in order the first time:

1. `npm run db:setup` with the RDS master user (creates the tables; a new database only, it drops tables).
2. Run `db/roles.sql` as the master user (creates `srca_app` and `srca_readonly`). Also load the lookup rows (`INSERT INTO pillars`, `provinces`, `support_types`) from `db/seed.sql`; the site and contact form need them.
3. Create the first staff login (a fresh database has none):
   `ADMIN_PASSWORD='at least 12 characters' RDS_HOSTNAME=... RDS_USERNAME=... RDS_PASSWORD=... npm run db:create-admin -- you@srca.org "Your Name"`
   The password is read from `ADMIN_PASSWORD`, never printed, and stored only as a bcrypt hash. Running it again for the same email resets that account's password.
   An optional third argument sets the role (`admin`, `editor` for Board, or `field` for Field staff; default `admin`). To recreate the three test accounts on RDS:
   ```bash
   export ADMIN_PASSWORD='ChangeMe!2026' RDS_HOSTNAME=... RDS_USERNAME=... RDS_PASSWORD=...
   npm run db:create-admin -- admin@srca.org  "Mere Tafe"     admin
   npm run db:create-admin -- editor@srca.org "John Kiriau"   editor
   npm run db:create-admin -- field@srca.org  "Grace Tanaboe" field
   ```
4. Configure and test code delivery before deploying two-step sign-in. For SES, set `EMAIL_PROVIDER=ses`, `AWS_REGION=us-east-1`, and `MAIL_FROM` to a verified sender. The Beanstalk instance role needs `ses:SendEmail` for that sender's identity. In the SES sandbox, staff recipients also need verification. The app still supports `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `MAIL_FROM` for SMTP. Test at least one real administrator and an editor before making the change live.
   The From field can show the project name, for example `Solomon Rise & Care <verified-sender@example.org>`. The approved demo sender domain is `solomonrise.3-05.is404.net`. SES verified the domain and DKIM. The custom MAIL FROM domain `bounce.solomonrise.3-05.is404.net` still needs its SPF and MX records, and the sender domain needs its DMARC TXT record. For temporary Gmail delivery, use `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, and an app password in an environment secret. Request SES production access and test real sign-in codes, confirmations, and notifications in controlled inboxes.
   **Existing database?** Take an RDS snapshot and check for legacy Viewer accounts before applying migrations. Migration 002 removes those accounts while preserving linked records and audit names. Run `npm run db:migrate` with the RDS master user before deploying Contact Us and the inquiry assistant. The `srca_app` role lacks schema change privileges.
5. `npm run check:db` with the same `RDS_*` values the app uses (ideally `srca_app`). Read-only. It checks the connection and TLS, every table in `db/schema.sql` (including `sessions`), the `public_results` and `business_latest` views, row counts, at least one active admin, the lookup data, and that the user can read and add rows everywhere but cannot change or delete `audit_log`. With no `RDS_*` settings it checks the local in-memory database instead.
6. `npm run check:site -- https://your-domain --expect-rds`. It checks `/health` (and that it says `rds`), every public page (with size and load time; warns over 1 MB), static files, security headers, that `/admin`, `/field` and the field API are locked when signed out, and the app's own 404 page.
   - Add `SRCA_TEST_EMAIL=... SRCA_TEST_PASSWORD=...` to also sign in, open three staff pages and sign out. Use the `https://` address: in production the session cookie only works over HTTPS.
   - It never changes data unless you add `--write`, which sends **one** test inquiry (name "Deploy Check", `deploy-check@example.com`). Mark it as spam afterwards.
   - Also run `node tools/devops/verify.mjs public https://your-domain` for the certificate and HTTP-to-HTTPS redirect.

**"nginx ... request never reached the app"**: on Beanstalk, nginx sits in front of Node. An nginx error page (it says "nginx" at the bottom) means nginx answered, not our app. **502** = the Node app is not running or crashed (check the Beanstalk logs; often a missing `SESSION_SECRET` or `RDS_*` setting). **504** = the app is stuck, often waiting on the database. **404** from nginx = the request is not being passed to the app.

`TRUST_PROXY_HOPS` (default 2 in production: ALB + nginx) tells Express how many proxies to trust so rate limits use the visitor's real IP.

Sessions are stored in the `sessions` table through Knex (connect-session-knex), so every server behind the load balancer shares them. The bundled AWS trust certificates verify the RDS server in us-east-1. Database setup leaves sample data out by default. Use `npm run db:setup -- --seed` only for a disposable test database.

## Requirements status

Done = built and tested locally. Partial = works but not everything asked. Not yet = still to do.

| Requirement | Status | Notes |
|---|---|---|
| Public pages: home, about, our work (per pillar), impact map, businesses, accountability, get involved (3 paths), contact | Done | [see the live public site](https://solomonrise.3-05.is404.net/)|
| Results calculated from approved field data, with as-of date | Done | `public_results` and `business_latest` views in `db/schema.sql` |
| Inquiry form with every field, consent, type pre-filled from Get involved paths, source page captured | Done | [see the inquiry form](https://solomonrise.3-05.is404.net/get-involved)|
| Contact Us general messages saved to CRM | Done | Use the General messages inbox filter; email notification is still sent when configured, and staff get a reply draft to review |
| Spam protection, rate limiting, repeat submitters matched by email | Done | Honeypot, 5 per 15 min per IP, and a staff spam review queue |
| Auto-reply to submitter, email to owner | Done | purchased email domain solomonriseandcare-sb.org |
| Staff login and roles: Admin, Board, Field staff | Done | Field staff can use only the field app. Board is stored as `editor`. Migration 005 adds the `field` role on RDS (`npm run db:migrate` with the master user). Staff accounts no longer store phone numbers |
| MFA for staff | Done | Codes go by email only, using amazon Simple Email Service (SES) |
| Staff accounts | Done | Anyone can request an account at `/admin/register`; they confirm their email with a code, then an admin approves it and picks the role on Users. Admins can also create accounts, edit details, turn them off and change roles |
| Lite CRM: notes, extra contacts, owner, statuses, filters, CSV export (admins), 5-business-day flag | Done | Filters remembered in a cookie |
| Field entry review: only approved entries go public | Done | can be viewed in the [field entry page] behind the admin login |
| Story/photo consent, guardian consent for children, withdraw removes from site | Done | can be managed in the [consent page](https://solomonrise.3-05.is404.net/admin/stories) behind the admin login|
| Page drafts, publish by editor/admin, version history | Done | Home intro and About text |
| Audit log of changes and exports | Done | App DB role cannot edit or delete it |
| Field app: offline, GPS, metrics, photos resized on phone, auto sync, resume | Done | install the PWA app from the [field app page](https://solomonrise.3-05.is404.net/field) or the android app from the [releases](https://github.com/IS-Junior-Core-3-5/Intex/releases) |
| Native Android field app (Kotlin/Compose, encrypted Room/SQLCipher, WorkManager sync) | Done | Vertical slice in `android/`: login, projects, 4 entry types, GPS, photos, consent, encrypted outbox, push sync. Pull sync, conflict UI, tombstones and remote wipe still to do |
| Airplane-mode test (10 entries with photos, nothing lost or duplicated) | Done | Passed automated and human tests |
| Conflicts: both versions kept, staff choose | Done | Server side works and re-sends no longer duplicate; the phone does not yet send `base_version` and `version` is never incremented |
| Inquiry triage (type, pillar, value, spam, owner) and editable first replies | Done | Rules classify inquiries; configured AI drafts reply wording. Staff review and send replies, including Contact Us drafts |
| AI donor update from field data | Done | Live Nova Micro drafts the opening. Approved figures link to their source entries in the staff portal |
| AI accuracy test on 30+ inquiries | Done | Evaluated rules and two live Nova models on the same 40 labeled fictional inquiries |
| University board: open problems | Done | Applications come through the form; rubric scoring and milestone payments not built |
| CRUD on all tables | Done | Content records (projects, business profiles, university problems, stories), inquiries, contacts (edit details and the About-page partner listing), notes, extra people, field entries, consents, pages and users. **Admins** can delete every record type behind a confirm box (`routes/deletes.js`, audited); projects with field entries and consents still in use are protected. Staff accounts are turned off rather than deleted so the audit log keeps its names |
| Low bandwidth (under 1 MB, readable on slow 3G) | Done | No framework, gzip, two font weights |
| WCAG 2.2 AA | Done | Labels, contrast, keyboard focus, skip link, 44px targets, no overflow at 375px. A full axe/Lighthouse and manual pass is still required: `docs/accessibility.md` |
| HTTPS, security headers, CSRF, parameterized SQL, session fixation protection | Done | deployed site passes browser https and security headers check |
| Daily backups + tested restore | Done | Automated backups verified in AWS (7 days, daily snapshots). Point-in-time restore drill run 3 Dec 2026: restored to a private instance in about 10.5 minutes, then deleted. Row counts not compared yet: `docs/backups.md` |
| SPF/DKIM/DMARC | Partial | The live app uses the verified SRCA sender and DNS records are public. See [Email delivery](docs/email-delivery.md) for recipient evidence and remaining tests. |
| Logo/brand deliverables | Done | Logo mark in `views/partials/logo.ejs`; icon bundle and download button in `branding/` |
| Threat model, admin guide, runbook, build vs. buy | Done | `docs/threat-model.md`, `docs/admin-guide.md`, `docs/runbook.md`, `docs/build-vs-buy.md` |
| Developer guide, data dictionary, API reference | Done | `docs/developer-guide.md`, `docs/data-dictionary.md`, `docs/api-reference.md` |
| Privacy: published policy, consent on every form, only needed data | Done | `/privacy` updated 3 Dec 2026 (date, AI tools, storage, retention, security); Contact and inquiry forms both require a consent checkbox: `docs/privacy.md` |
| Running costs, accessibility, acceptance test | Done | `docs/running-costs.md`, `docs/accessibility.md`, `docs/staff-acceptance-test.md`. Costs are estimated; audit and acceptance test are still open |
| IS 403: landing page, login, metric for logged-in users, cookies, external API, comments | Done | live site includes landing page, pages that load information from the database, session cookies, openstreetmap api, and comments in the code |
| IS 402: 3NF schema, SQL create + populate script | Done | ERD: `docs/database/erd.md` (24 tables, generated from `db/schema.sql` and verified identical to production RDS on Dec 2). Normalization steps: `docs/database/intex_database.xlsx` |
| IS 404: Beanstalk, RDS, Secrets Manager, HTTPS, custom DNS, handoff | Done | Live at https://solomonrise.3-05.is404.net (HTTPS + HTTP redirect, `/health` reports `rds`). Handoff, saved configuration and VPC CloudFormation (extra credit): `docs/is404/`, `tools/devops/production/vpc.yml` |

## AI features

**Project-owned service.** Use Amazon Bedrock and `amazon.nova-micro-v1:0` in `us-east-1`. Set `AI_PROVIDER=bedrock` in Elastic Beanstalk to enable it. The AWS SDK uses the EC2 instance profile for credentials. The project account returned live responses, and IAM policy simulation allowed the existing Beanstalk role to invoke this model. The deployed app still needs configuration and a smoke test. An organization-owned direct Claude API key remains an optional alternative through `AI_PROVIDER=claude` and `AI_API_KEY`.

**Provider inputs.** Get Involved and General Contact inquiries are classified inside the app. A reply draft request receives the resulting type and pillars, and standard reply copy chosen by the app. The raw message, giving range, contact details, beneficiary data and photos stay inside the app. Contact Us messages are saved as general CRM inquiries, and staff must review and send any suggested reply. For donor drafts, the provider receives topic categories, metric labels and an optional story theme. The app inserts the approved figures, project names and staff-screened story excerpt after generation.

**Triage and replies.** Open **Inquiries (CRM)**. Edit the suggested classifications and owner, and use **Spam review** to confirm or dismiss a flag. Staff corrections and edits to first replies are captured in `ai_overrides`. The form sends a fixed receipt acknowledgment. A drafted reply requires staff review and an explicit Send action. If SES or SMTP rejects the message, the draft remains available in the staff session and the inquiry stays unanswered. The local sandbox test used a verified test inbox. The live site needs domain verification, sender authentication, permission for its role to send, and SES production access for general recipients.

**Donor updates.** Open **Donor updates**, pick a period, and optionally select an eligible published story, enter a de-identified excerpt, and confirm that you screened it. The draft reports the latest approved people-served count and employee count of each applicable project in that period. Every displayed figure links to its approved staff source. Review those links, edit the subject and opening, and approve before sharing. The draft lives in the current staff session. Approval is audited, and changes to figures or story consent invalidate the draft. Staff handle external distribution.

**Outage behavior.** When the provider is disabled, times out, or returns unusable data, the inbox uses its standard reply and Donor updates uses a standard opening. Rules continue to classify inquiries, and staff retain the same review controls.

**Monthly model cost.** At US$0.035 per million input tokens and US$0.14 per million output tokens, 500 replies at 800 input and 250 output tokens each plus 20 donor drafts at 2,000 input and 500 output tokens each would cost about US$0.034 per month. These are planning assumptions for model usage. [AWS Nova pricing](https://aws.amazon.com/blogs/machine-learning/prompting-for-the-best-price-performance/)

### Inquiry evaluation

`npm run evaluate:ai` scores the rules against 40 labeled fictional inquiries, including ambiguous categories, mixed pillars and legitimate messages with spam-like wording. With project AWS credentials, `AI_PROVIDER=bedrock npm run evaluate:ai -- --provider` exercises the shipped split between rules and live drafts. Add `--compare` to score model-only classifications and `BEDROCK_MODEL_ID=amazon.nova-lite-v1:0` to try Nova Lite.

| Measure | Rules | Live Nova Micro | Live Nova Lite |
|---|---|---|---|
| Type | 39/40 | 34/40 | 34/40 |
| Exact pillar set | 38/40 | 36/40 | 37/40 |
| Likely value | 36/40 | 26/40 | 31/40 |
| Spam | 38/40 | 38/40 | 38/40 |
| Suggested owner role | 39/40 | 39/40 | 39/40 |

Each classification run had one spam false positive and one missed spam inquiry. The rules were more accurate on type, pillars, and likely value, so they supply the staff suggestions. Live Nova Micro returned valid drafts for all 36 eligible first replies and all five fictional donor scenarios. The local website also stored a live first reply and generated and approved a live donor draft. These checks cover output format, basic content constraints, and integration. Staff review remains part of both workflows.

**Development disclosure.** Codex helped review the INTEX brief, implement these workflows, create fictional evaluation fixtures, and run tests. Runtime use of Amazon Nova is documented above.

## Field language and usability

The web field app uses short action labels and distinguishes **Saved on this phone** from **Sent to the office**. Field staff can enter structured counts and save without a connection. Notes are optional for routine reports, and story and photo sharing still use the permission workflow.

Use plain English across the public site, field apps and staff portal. Keep instructions short and pair action labels with familiar visuals. Use structured choices and optional notes to reduce typing. Provide equivalent labels for screen readers. If a staffed contact is available, give users a clear way to ask for help.

For team usability checks, ask someone who did not build the screen to complete a first report in airplane mode without coaching. Ask them to show where the saved report is and explain when the office will receive it. Include a photo without permission to share and ask what happens to it. Record where they hesitate, misread a label or need help. These checks reveal interface problems. Comprehension among Solomon Islands users with limited English remains unverified.

Keep Pijin rewriting and recorded Pijin help as future work while the team lacks fluent reviewers. If reviewers become available, start with fictional visit notes and mixed Pijin–English examples. Keep the original note, offer the suggested summary after sync, and let a staff reviewer accept, edit or discard it. Leave counts, dates, permission decisions and sharing under staff control. The field workflow and the three features in the brief can proceed independently of that pilot.

## Testing

- `npm test`: page and field API smoke tests followed by the AI tests (no browser needed).
- `npm run test:ai`: local database migration, intake, overrides, reply approval and retry, source-linked donor drafts, access controls, consent withdrawal, and the labeled inquiry evaluation.
- `node scripts/test-ai-features.js --bedrock-live`: exercise the actual Bedrock adapter through the local website and seeded database with fictional data. Use project AWS credentials. Email delivery remains simulated in this test.
- Full browser test used during development: contact form errors and submit, sign in, reply, status/owner change, notes, CSV export, publish a page draft, and the airplane-mode test with 10 photo entries. All passed on 30 Nov 2026.

## Notes for the team

- All database code uses Knex: `const { knex } = require('../src/db')`, then `knex('table').where(...)`. Use `knex.raw('... ?', [value])` only for SQL Knex can't express, and always pass values as bindings (never build SQL strings from user input).
- The same Knex code runs locally (PGlite) and on AWS RDS (`pg` driver); only the environment variables change.
- Two-step sign-in is back: every staff sign-in needs the password and a one-time code sent by email. "Staff sign in" is in the bar at the top of every public page.
- Staff who forget their password use **Forgot your password?** on the sign-in page (`/admin/forgot-password`): a one-time link by email, valid 30 minutes. `npm test` includes `scripts/test-password-reset.js`.
- Sign-in codes can't reach `@byu.edu` addresses; the sign-in and request-account pages tell staff to use a personal email.
- New staff request an account at `/admin/register`. Requests can't sign in until an admin approves them on **Users and roles** (admins get an email for each request).

## Handoff
Start with **[docs/handoff.md](docs/handoff.md)** — what is ready, what is still open, who owns each account, and the sign-off checklist. The full document index is **[docs/README.md](docs/README.md)**.

| Document | Audience | Covers |
|---|---|---|
| [docs/handoff.md](docs/handoff.md) | SRCA leadership, incoming maintainer | Readiness, open items, ownership, sign-off |
| [docs/developer-guide.md](docs/developer-guide.md) | Incoming maintainer | Code layout, request lifecycle, common changes, debugging |
| [docs/data-dictionary.md](docs/data-dictionary.md) | Developer, DBA | Every table, column, relationship and view |
| [docs/api-reference.md](docs/api-reference.md) | Mobile/API developer | Field sync API, impact-map API, photo endpoints |
| [docs/admin-guide.md](docs/admin-guide.md) | SRCA staff | Day-to-day use, no coding |
| [docs/runbook.md](docs/runbook.md) | Operator | Health, deploy, rollback, restore, email, secrets |
| [docs/build-vs-buy.md](docs/build-vs-buy.md) | Decision makers | Build, configure or buy for CRM, site, email |
| [docs/running-costs.md](docs/running-costs.md) | Finance, SRCA leadership | Every paid service and the monthly estimate |
| [docs/backups.md](docs/backups.md) | Operator | Backup settings and the required restore drill |
| [docs/email-delivery.md](docs/email-delivery.md) | Operator | SES, SPF/DKIM/DMARC, delivery testing |
| [docs/privacy.md](docs/privacy.md) | SRCA, developer | Data inventory, consent, retention, gaps |
| [docs/accessibility.md](docs/accessibility.md) | Developer, tester | WCAG 2.2 AA evidence and audit plan |
| [docs/staff-acceptance-test.md](docs/staff-acceptance-test.md) | SRCA staff, INTEX lead | The three no-help tasks before sign-off |

**Before sign-off:** configure SES and DNS, enable MFA for every staff account, compare row
counts at the next RDS restore drill (the first drill ran 3 Dec 2026), confirm the retention schedule in the
privacy policy, complete the accessibility audit, and pass the staff acceptance test. Owners and evidence are listed in
[docs/handoff.md](docs/handoff.md#open-items-before-sign-off).

### Branding Handoff
[![](/branding/download_button.svg)](/branding/deliverable_icons.zip)
Click the button above to download a zip containing the three logo variants (full, compact, micro) in color, black, and white. Also available in multiple formats
