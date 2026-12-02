# Intex
Solomon Rise & Care Association (SRCA): BYU Fall 2026 INTEX project.

## Team (Section 3, Group 5)
- Jason Marks: Product Owner
- Brinley Gregory: Scrum Master
- Andrew Gardner: Developer
- Jack Mair: Developer

## Live Site Deployed on AWS
- https://solomonrise.3-05.is404.net/

## Project links
- Trello: https://trello.com/b/Mx27rQ4D/intex
- FigJam: https://www.figma.com/board/Yx5aFXlEKdau12bfBdq7nD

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

Open **Staff site → Site content** to edit public copy. Save a draft and publish it from version history. An earlier version can be republished from the same history. **Preview** opens the real page in a new tab with the text currently in the editor, a saved version, or every saved draft for that page applied. Previews work only in the staff member's own signed-in session, never publish anything, and ask search engines not to index the page. **Content records** edits projects, business profiles, and university problem listings. Use **Field entries** to correct reported numbers and approve them for public results, and **Stories and consent** to manage story drafts and publishing.

The app adds missing site content sections to an existing database at startup when an active admin exists. Published copy already in the database is kept. Creating the first admin also adds those sections.

**Demo staff accounts** (password `ChangeMe!2026` for all; change before going live):

| Email | Role | Can do |
|---|---|---|
| admin@srca.org | admin | Everything, CSV export, users, audit log |
| editor@srca.org | editor | Reply, update records, approve field entries, publish |
| field@srca.org | editor | Same as editor; use this one for the field app |
| viewer@srca.org | viewer | Read only |

## Folder map (where to change things)

```
index.js              App setup: security headers, sessions, HTTPS redirect, /health
routes/public.js      Public pages + the inquiry form (validation, spam checks, auto-reply)
routes/admin.js       Login, inbox (Lite CRM), field entry review, projects/businesses, pillars, university board, stories/consent, site content, users, audit
routes/field.js       Field app page
routes/field-api.js   Offline sync API (no duplicates, conflict handling)
src/db.js             Knex setup: `pg` driver for RDS, PGlite for local in-memory
src/auth.js           Passwords (bcrypt), role checks
src/ai.js             AI triage + draft replies (with rule-based fallback)
src/services.js       Email (Amazon SES) + weather API (Open-Meteo)
src/site-content.js   Defaults and field rules for every editable public page section
src/preview.js        Short-lived, session-scoped previews of unpublished page text
src/helpers.js        Audit log, CSRF protection, business-day math, text formatting
views/                EJS templates (public/, admin/, field/, partials/)
public/css/site.css   All styles (design tokens at the top)
public/img/           Brand assets: scra-logo.svg (full colour), scra-logo-black.svg,
                      scra-logo-white.svg (monochrome), plus favicon and touch icon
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
intex_erd.png         ERD, matches db/schema.sql
```

Diagrams (ERD, architecture, data flow): [docs/architecture](docs/architecture/).

**Common updates**
- Add or edit a project, business or province: staff admin → **Projects** (`/admin/projects`). Deactivating a project hides it from the public site and field app but keeps its records.
- Change the words on a public page: staff admin → **Site content** (`/admin/pages`). This covers the home headline and intro, About, Our work, Impact map, Businesses, Accountability, Privacy, Get involved paths, the University board heading, Contact and the thank-you page. Saving creates a draft; an editor or admin publishes it from the version history. **Preview** shows the text currently in the editor on the real page without saving, **Preview page** shows all saved drafts for that page, and every version in the history also has its own Preview link. Previews are private to the signed-in session and marked `noindex`.
- Change a pillar name or goal: staff admin → **Pillars** (`/admin/pillars`). Names update the main menu, home page and project form; goals appear on the Our work and pillar pages.
- Add or edit an open problem for student teams: staff admin → **University board** (`/admin/university-problems`). Only problems with status **open** are public.
- Change the built-in default text or add a new editable section: edit `src/site-content.js`, then use the matching key in `routes/public.js` and the view.
- Add a page: add a route in `routes/public.js` and a view in `views/public/`, then a link in `views/partials/site-header.ejs`.
- Change colors or fonts: the `:root` block at the top of `public/css/site.css`.
- Change the brand logo or favicon: replace `public/img/scra-logo.svg`, then regenerate `favicon-32.png` and `apple-touch-icon.png` from it. The black and white versions sit next to it in `public/img/` and are served at `/img/scra-logo-black.svg` and `/img/scra-logo-white.svg`.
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
   An optional third argument sets the role (`admin`, `editor` or `viewer`; default `admin`). To recreate the four test accounts on RDS:
   ```bash
   export ADMIN_PASSWORD='ChangeMe!2026' RDS_HOSTNAME=... RDS_USERNAME=... RDS_PASSWORD=...
   npm run db:create-admin -- admin@srca.org  "Mere Tafe"     admin
   npm run db:create-admin -- editor@srca.org "John Kiriau"   editor
   npm run db:create-admin -- field@srca.org  "Grace Tanaboe" editor
   npm run db:create-admin -- viewer@srca.org "Ruth Aleve"    viewer
   ```
4. Deploy to Beanstalk.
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
| Public pages: home, about, our work (per pillar), impact map, businesses, accountability, get involved (3 paths), contact | Done | |
| Results calculated from approved field data, with as-of date | Done | `public_results` and `business_latest` views in `db/schema.sql` |
| Inquiry form with every field, consent, type pre-filled from Get involved paths, source page captured | Done | |
| Spam protection, rate limiting, repeat submitters matched by email | Done | Honeypot field + keyword check + 5 per 15 min per IP |
| Auto-reply to submitter, email to owner | Done | Needs SES SMTP settings to actually send; logs otherwise |
| Staff login and roles (admin/editor/viewer) | Done | |
| MFA for staff | Removed | Team decision: not needed for this site. Passwords are bcrypt-hashed and sign-in is rate limited |
| Lite CRM: notes, extra contacts, owner, statuses, filters, CSV export (admins), 5-business-day flag | Done | Filters remembered in a cookie |
| Field entry review: only approved entries go public | Done | |
| Story/photo consent, guardian consent for children, withdraw removes from site | Done | |
| Page drafts, publish by editor/admin, version history | Done | All public page copy (Site content); defaults live in `src/site-content.js` |
| Audit log of changes and exports | Done | App DB role cannot edit or delete it |
| Field app: offline, GPS, metrics, photos resized on phone, auto sync, resume | Done | |
| Native Android field app (Kotlin/Compose, encrypted Room/SQLCipher, WorkManager sync) | Partial | Vertical slice in `android/`: login, projects, 4 entry types, GPS, photos, consent, encrypted outbox, push sync. Pull sync, conflict UI, tombstones and remote wipe still to do |
| Airplane-mode test (10 entries with photos, nothing lost or duplicated) | Done | Passed in an automated browser test |
| Conflicts: both versions kept, staff choose | Partial | Server side works and re-sends no longer duplicate; the phone does not yet send `base_version` and `version` is never incremented |
| AI triage (value, spam, owner) + draft replies, staff approve, overrides logged | Done | See AI section |
| AI donor update from field data | Not yet | |
| AI accuracy test on 30+ inquiries | Not yet | Override log is in place to measure it |
| University board: open problems | Partial | Open problems are edited in staff admin; applications come through the form. Rubric scoring and milestone payments not built |
| CRUD on all tables | Partial | Inquiries, contacts, notes, entries, stories, consents, projects, businesses, provinces, pillars, university problems, page text, user roles. Not yet: new users |
| Low bandwidth (under 1 MB, readable on slow 3G) | Done | No framework, gzip, two font weights |
| WCAG 2.2 AA | Partial | Labels, contrast, keyboard focus, skip link, 44px targets, no overflow at 375px. Needs a full Lighthouse/axe pass |
| HTTPS, security headers, CSRF, parameterized SQL, session fixation protection | Done | |
| Daily backups + tested restore | Not yet | Turn on RDS automated backups; restore once before launch |
| SPF/DKIM/DMARC | Not yet | DNS records when SES is set up |
| Logo/brand deliverables | Partial | Logo mark in `views/partials/logo.ejs`; full logo files not made |
| Threat model, admin guide, runbook | Not yet | |
| IS 403: landing page, login, metric for logged-in users, cookies, external API, comments | Done | Overview page metrics; Open-Meteo weather API |
| IS 402: 3NF schema, SQL create + populate script | Done | ERD: `intex_erd.png` (23 tables, matches `db/schema.sql`). Normalization steps: `docs/database/intex_database.xlsx` |
| IS 404: Beanstalk, RDS, Secrets Manager, HTTPS, custom DNS | Done | Live at https://solomonrise.3-05.is404.net (HTTPS + HTTP redirect, `/health` reports `rds`; checked 1 Dec 2026). Staff test accounts still need creating on RDS (see "Checking a deployment", step 3) |

## AI features

- **Service:** Claude (Anthropic API), model `claude-haiku-4-5`, turned on by setting `AI_API_KEY`.
- **Data sent:** only the inquiry's type, giving range and message text. Never beneficiary information or photos.
- **Human review:** AI only suggests a value, an owner and a draft reply. Staff edit and click Send. Nothing is sent automatically. When staff change the suggested owner or edit the draft, it is logged in `ai_overrides`.
- **If the service is down or no key is set:** keyword rules give the same fields, so the inbox keeps working.
- **Cost:** about $0.001 per inquiry at Haiku pricing; under $1/month at SRCA's volume (check current pricing).

## Testing

- `npm test`: page smoke test (no browser needed).
- Full browser test used during development: contact form errors and submit, sign in, reply, status/owner change, notes, CSV export, publish a page draft, and the airplane-mode test with 10 photo entries. All passed on 30 Nov 2026.

## Notes for the team

- All database code uses Knex: `const { knex } = require('../src/db')`, then `knex('table').where(...)`. Use `knex.raw('... ?', [value])` only for SQL Knex can't express, and always pass values as bindings (never build SQL strings from user input).
- The same Knex code runs locally (PGlite) and on AWS RDS (`pg` driver); only the environment variables change.
- Two-step sign-in (MFA) was removed at the team's request. "Staff sign in" is in the bar at the top of every public page.
