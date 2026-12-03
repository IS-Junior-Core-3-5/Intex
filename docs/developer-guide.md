# Developer guide

How the SRCA application is put together, how to run it, and where to change things. This is the
guide for whoever maintains the code after the INTEX handoff.

**Source revision:** `5e87637` (`main`) · **Last reviewed:** 2 December 2026

Related: [architecture diagrams](architecture/README.md) · [data dictionary](data-dictionary.md) ·
[API reference](api-reference.md) · [runbook](runbook.md) · [root README](../README.md)

## 1. Quick start

Requirements: **Node.js 20+** (CI and the deployed app use Node 24), npm, and no database for local
development.

```bash
git clone https://github.com/IS-Junior-Core-3-5/Intex.git
cd Intex
npm ci
npm start                 # http://localhost:8080
```

With no `RDS_*` variables, the app starts an **in-memory PGlite** PostgreSQL database, loads
`db/schema.sql` and `db/seed.sql`, and seeds the editable page copy. Everything resets when the
process stops.

To keep local changes between restarts:

```bash
LOCAL_DB_DIR=/tmp/srca-local npm start
```

If `LOCAL_DB_DIR` points at a non-empty directory that is not an SRCA database, startup refuses
rather than mixing data.

### Demo accounts

| Email | Role | Password |
|---|---|---|
| `admin@srca.org` | admin | `ChangeMe!2026` |
| `editor@srca.org` | editor | `ChangeMe!2026` |
| `field@srca.org` | editor | `ChangeMe!2026` |

Sign-in is password **then** a 6-digit code. Locally, with no email settings, the code is
printed in the server log and shown on the code page. That test-mode display never appears in
production.

Useful commands:

| Command | Purpose |
|---|---|
| `npm start` | Run the app |
| `npm run dev` | Run with `node --watch` (restarts on file changes) |
| `npm test` | Start the app on the in-memory database and run the smoke suite |
| `npm run db:setup` | **Destructive.** Create tables on RDS; `--seed` also loads sample data |
| `npm run db:migrate` | Apply `db/migrations/*.sql` to an existing RDS database |
| `npm run db:create-admin -- email "Name" [role]` | Create or reset a staff account. `role` is `admin` or `editor`. Set `ADMIN_PASSWORD` in the environment; it is never passed on the command line |
| `npm run check:db` | Read-only database health and privilege checks |
| `npm run check:site -- https://host --expect-rds` | Live site, headers, page and lock-out checks |

`db:setup` runs `schema.sql`, which **drops every table**. Never point it at live data.

## 2. Stack and layout

| Layer | Choice |
|---|---|
| Runtime | Node.js 20+ (24 in CI/production) |
| Web framework | Express 5 |
| Views | EJS server-rendered templates |
| Database access | Knex query builder |
| Database | PostgreSQL 15+ on RDS; PGlite locally |
| Sessions | `express-session`; `connect-session-knex` on RDS, memory locally |
| Auth | `bcryptjs` passwords, HMAC-hashed one-time codes |
| Email | Amazon SES (API or SMTP via `nodemailer`) |
| Map | Leaflet 1.9.4 (vendored) with OpenStreetMap tiles |
| Styling / client JS | Plain CSS and vanilla JavaScript; no build step |
| Native app | Kotlin + Compose in `android/` |

Key files:

```
index.js                 App setup, middleware order, health check, route mounts, error handler
routes/public.js         Public pages, inquiry + Contact forms, impact map API, public photos
routes/admin.js          Login, MFA, CRM, field review, consent, pages, users, audit, CSV export
routes/field.js          Field PWA page
routes/field-api.js      JSON sync API for the PWA and Android app
routes/content-records.js  CRUD for projects, businesses, university problems
src/db.js                Knex + PGlite/RDS selection, startup migrations
src/rds-config.js        RDS connection and TLS settings
src/auth.js              Passwords, one-time codes, roles, account states
src/helpers.js           Audit log, CSRF, business-day math, formatting
src/services.js          SES email, Open-Meteo weather
src/ai.js                Claude triage + rule-based fallback
src/site-content.js      Editable page sections and starter copy
public/js/site.js        Menu, inline editing, photo crop, form error focus
public/js/field.js       PWA UI, IndexedDB queue, photo resizing
public/js/field-sync.js  Shared sync logic (page and service worker)
public/sw.js             Service worker / background sync
db/schema.sql            3NF schema, indexes, public views
db/seed.sql              Local sample data
db/migrations/           Forward-only changes for existing RDS databases
views/                   EJS templates (public, admin, field, partials)
scripts/                 Setup, migration, admin creation, checks, smoke test
```

## 3. Request lifecycle

`index.js` registers middleware in this order:

1. `GET /health` — runs **before** everything else. It checks `SELECT 1` and returns
   `{"status":"ok","database":"rds"}` or `503 {"status":"error","database":"unreachable"}`.
2. Production HTTP→HTTPS redirect (unless `FORCE_HTTPS=false`).
3. `helmet` security headers and CSP; `compression`.
4. Body parsers: URL-encoded (200 KB) and JSON (6 MB, for base64 photos).
5. Static files:
   - `/` → `public/` (`max-age=7d` in production)
   - `/vendor/leaflet/1.9.4` → vendored Leaflet (`max-age=1y`, immutable in production)
6. `express-session` — 90-day rolling cookie (renewed on every request), `httpOnly`, `sameSite=lax`, `secure` in production.
   On RDS the store is the `sessions` table; locally it is memory.
7. **Fresh user check** — every request re-reads `staff_users` so a deactivated account or changed
   role takes effect immediately, not when the session expires.
8. View locals (`user`, `path`, formatting helpers, flash message).
9. CSRF middleware — creates a session token, checks `_csrf` or `X-CSRF-Token` on every POST
   **except** `/api/field`.
10. Routes: `/` public, `/admin`, `/field`, `/api/field`.
11. 404 handler, then the error handler. Errors under `/api/` return
    `{ "error": "bad_request" | "server_error" }` instead of HTML.

The health check deliberately bypasses Helmet, sessions and the database-dependent content
middleware so the load balancer can call it quickly.

## 4. Route map

### Public (`routes/public.js`)

| Method | Path | Notes |
|---|---|---|
| GET | `/` | Home; results come from `public_results` |
| GET | `/about`, `/our-work`, `/our-work/:slug` | Editable copy + approved results |
| GET | `/impact` | Results, spending breakdown, map data |
| GET | `/api/impact-map` | GeoJSON; see [API reference](api-reference.md) |
| GET | `/businesses`, `/university-projects`, `/get-involved[/:path]` | Content pages |
| POST | `/get-involved` | Inquiry form |
| GET/POST | `/contact` | General message form |
| GET | `/privacy`, `/thanks` | Static/confirmation pages |
| GET | `/photos/:id` | Only approved entries with active consent |

The public router loads `contact` and pillar page content for every request except `/admin`,
`/field`, `/api` and `/photos`.

### Staff (`routes/admin.js`)

| Area | Paths |
|---|---|
| Sign-in | `/admin/login`, `/admin/verify`, `/admin/verify/resend`, `/admin/register`, `/admin/logout` |
| Inline editing | `/admin/inline-edit/*` (drafts, publish, section values, photo list) |
| Home | `/admin` → redirects to `/` |
| CRM | `/admin/inquiries`, `/admin/inquiries/:id`, update/spam/reply, notes, extra people |
| CRM export | `/admin/export.csv` (admin only; audited; CSV-injection protected) |
| Field review | `/admin/field-entries`, `/:id/review`, `/:id/metrics` |
| Consent | `/admin/stories`, `/admin/consents/:id/withdraw` |
| Content records | `/admin/content-records/:kind` (projects, businesses, university-problems) |
| Users | `/admin/users` plus approve/reject/role/active (admin only); `/admin/users/:id/edit` lives in `routes/staff-users.js` |
| Audit | `/admin/audit` (admin only) |

`router.use(requireStaff)` sits after the sign-in routes, so everything below it needs a session.

### Field

| Path | Purpose |
|---|---|
| `/field` | Installable PWA (HTML) |
| `/api/field/*` | JSON API used by the PWA and Android app |

## 5. Authentication and authorization

- **Passwords:** bcrypt, cost 12. Minimum length 12. Hashes never leave the server.
- **One-time codes:** 6 digits, 10-minute expiry, 5 tries, stored as
  `HMAC-SHA256(SESSION_SECRET, code_id + ":" + code)`. A correct code marks the contact verified.
- **Sign-in:** password → `202`/redirect to code page → code → session regenerated to prevent
  session fixation.
- **Sessions:** 90 days, renewed on every request, so active staff never sign in again. Sign-out, deactivation and password reset end them at once. Stored in PostgreSQL on RDS so all Beanstalk instances share them.
- **Roles:** `editor` can reply, review, publish, manage consent and content records; `admin` can
  also export CSV, manage users and read the audit log. There is no `viewer` role; migration 002
  removed it.
- **Middleware:** `requireStaff` redirects to sign-in and remembers `returnTo`.
  `requireRole('editor')` also accepts admins; `requireRole('admin')` accepts only admins.
- **Rate limits:** sign-in 10 per 15 minutes; code checks 20 per 15 minutes; sign-up 5 per hour;
  public forms 5 per 15 minutes per IP.
- **CSRF:** every staff/public form carries `_csrf`. The field API is exempt because it is a JSON
  API authenticated by the session cookie; it is not called cross-site.

Security invariants to preserve:

1. Never trust a role from the session alone — the fresh-user middleware exists for a reason.
2. Never build SQL with string concatenation; use Knex bindings or `knex.raw('... ?', [value])`.
3. Never put personal data in `audit_log.detail`.
4. Never serve a photo without checking **approved entry + active consent**.
5. Never publish results from `field_entries` unless `review_status = 'approved'`.
6. Keep secrets in Secrets Manager/environment variables, never in the repo.
7. Inline scripts are blocked by CSP; put JavaScript in `public/js/`.

## 6. Database layer

`src/db.js` chooses the driver:

- **RDS:** when `NODE_ENV=production`, `RDS_HOSTNAME`, or `DATABASE_URL` is set. Uses `pg`, TLS with
  the bundled `db/us-east-1-rds-ca.crt` and `rejectUnauthorized: true`. Set `RDS_SSL=false` only for
  a local non-production database.
- **Local:** otherwise uses PGlite plus `knex-pglite`. It loads `schema.sql` + `seed.sql` once if
  the database is empty, then seeds missing page content.

Startup runs `db/migrations/*.sql` on RDS. If the app role lacks DDL permission, the error is logged
and the app continues — run `npm run db:migrate` with the master user. A skipped migration can
break sign-in, so check the startup log after every deploy.

Schema rules:

- Every table has a surrogate integer primary key; natural keys get `UNIQUE`.
- Approved field data feeds the `public_results` and `business_latest` views. Public pages never
  read raw entries for headline numbers.
- `page_versions` has a partial unique index (`one_published_version`) so each page has at most one
  published version.
- `audit_log` is append-only for the app role (`db/roles.sql` revokes UPDATE/DELETE).
- 24 tables are defined in `schema.sql`; the current ERD is [database/erd.md](database/erd.md).
  See [data-dictionary.md](data-dictionary.md) for the current list.

Changing the schema safely:

1. Edit `db/schema.sql` for fresh installs.
2. Add a new numbered file in `db/migrations/` that is safe to run more than once
   (`IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, guarded `DO $$` blocks).
3. Update `db/seed.sql` only if the sample data should include it.
4. Update `scripts/check-db.js` if it has an explicit expectation, and the data dictionary/ERD.
5. Test locally, then run `npm run db:migrate` with the master user before deploying the app.
6. Take an RDS snapshot first if the migration changes existing rows.

## 7. Site content and inline editing

- `src/site-content.js` defines every editable section (`home-intro`, `about-profile`, `contact`,
  `privacy`, pillar pages, and so on) and its default copy.
- At startup, `seedSiteContent` inserts a published `page_versions` row for any section that has no
  published version. It needs at least one active admin as the author, so a brand-new database
  with no staff gets no page content until an admin exists and the app restarts.
- Editors use **Edit mode** on a public page. Each change saves a draft scoped to the editor's
  session; **Publish changes** publishes that session's drafts for the page and archives the old
  published row.
- Routes read published fields through the `pageContent()` helper (a wrapper around
  `publishedPages()`), which returns `sectionFields()` for sections that define `fields`. To add an
  editable field: add it to the section's `fields` in `src/site-content.js`, add
  `data-inline-edit="section.key"` to the template, and make sure `scripts/smoke-test.js` still
  passes.
- Banner images and crops are validated server-side: JPEG/PNG/WebP, max 2 MB after base64 decode,
  zoom 1–2, crop 0–100, and the image must be an approved photo with active consent.

## 8. Offline field sync

The PWA and Android app both call `/api/field`. The design rules:

- The phone generates a UUID per entry and per photo.
- Re-sending the same UUID never duplicates: the server returns `already_saved`.
- An edit sends `base_version`. If it matches the server, the edit applies, the version increments,
  and the entry goes back to `pending` for review.
- If the version has moved on, the server stores the phone's copy as a **conflict** entry
  (`conflict_of` points at the original) and staff choose which one to approve. The conflict UUID is
  derived from the payload hash, so a retried conflict upload is not duplicated.
- Photos upload separately after the entry, can resume one at a time, and are capped at 1.5 MB
  decoded. Consent IDs are linked to the photo.
- The phone deletes its copy only after the server confirms.

Full endpoint details, payloads and status codes: [api-reference.md](api-reference.md).

## 9. Tests and checks

`npm test` (`scripts/smoke-test.js`) starts the app against PGlite and checks:

- every public page returns HTML;
- Contact form validation, CRM storage and confirmation text;
- admin password → MFA code → signed-in session, toolbar and role menus;
- the General messages filter;
- viewer accounts are gone and the role is rejected;
- field API login/MFA, projects, create, retry idempotency, edit, stale-edit conflict, logout.

There is no separate unit-test framework. When you change behaviour, extend the smoke test rather
than adding a second harness.

Other checks:

- `npm run check:db` — read-only: connection/TLS, tables and views, row counts, active admin,
  lookup data, least-privilege audit-log permissions.
- `npm run check:site -- <url> --expect-rds` — live pages, size/time warnings, static assets,
  security headers, signed-out lock-out, 404 page, optional authenticated smoke.
- `node tools/devops/verify.mjs public <url>` — certificate and HTTP→HTTPS redirect.

CI (`.github/workflows/verify.yml`) runs on Node 24: locked install, `npm test`, production install,
a check that production rejects missing settings, a startup test with disposable PostgreSQL, then
packages the exact SHA for Beanstalk.

## 10. Common changes

**Add a public page**

1. Add a route in `routes/public.js`.
2. Add `views/public/<page>.ejs` including `partials/site-header`/`site-footer`.
3. Add a nav/footer link in `views/partials/site-header.ejs` or `site-footer.ejs`.
4. If the copy should be editable, add a section to `src/site-content.js` and use
   `publishedPages()`.
5. Extend the smoke test and run it.

**Add a staff tool**

1. Add the route below `router.use(requireStaff)` in `routes/admin.js`.
2. Guard writes with `requireRole('editor')` or `requireRole('admin')`.
3. Audit every state change with `audit(req, action, entity, id, detail)`.
4. Add a link to `views/partials/admin-menu.ejs` for the right role.
5. Add CSRF to every form; keep validation server-side.

**Add a database table or column**

Follow “Changing the schema safely” above. Never edit an old migration that has already run in
production; add a new one.

**Add or change a setting**

1. Read it from `process.env` where needed; do not hard-code secrets.
2. Document it in `README.md`, `.env.example` and the runbook/config table.
3. If production must reject a missing value, fail at startup (like `SESSION_SECRET`).

**Change a role or permission**

Update the DB `CHECK`, `src/auth.js` rank/middleware, the admin menu, the routes, the smoke test
and a migration. Removing a role needs a data migration like `002-remove-viewer-accounts.sql`.

## 11. Debugging

| Symptom | Check |
|---|---|
| App exits at startup | `SESSION_SECRET` length (≥32 in production), `RDS_*` values, DB reachable |
| `Database migration skipped (...)` | Run `npm run db:migrate` with the master user; then restart |
| Sign-in code never arrives | Email (SES/SMTP) settings; SES sandbox; check `[email not sent...]` logs |
| Local data disappeared | Expected with the in-memory DB; set `LOCAL_DB_DIR` |
| Local DB refuses to start | `LOCAL_DB_DIR` must be empty or an SRCA database |
| 502 on Beanstalk | Node crashed; read `web.stdout.log` / nginx error log; check env settings |
| Emails go to spam | SPF/DKIM/DMARC; see [email-delivery.md](email-delivery.md) |
| Map tiles blocked | CSP `imgSrc` must include `https://tile.openstreetmap.org` |
| Photo upload 413 | Base64 body over the 6 MB JSON limit or decoded image over 1.5 MB |
| Rate-limit everyone shares one bucket | `TRUST_PROXY_HOPS` must match the proxies in front of Node |

Logs: Beanstalk → **Logs → Request last 100 lines** or **Download full logs**. The app logs email
failures without personal content.

## 12. Gotchas worth knowing

- **`/health` bypasses middleware.** Don't add auth or DB-dependent content before it.
- **Local PGlite is in-memory by default.** Restarting resets all edits and sample data.
- **`db:setup` is destructive.** It drops tables. Use `db:migrate` for existing databases.
- **Migration failures are non-fatal at startup.** The app can start with an old schema; read the log.
- **Page content seeding needs an admin.** A fresh production DB has no staff; create one, then restart.
- **Inline drafts are session-scoped.** Two editors can have separate drafts; publishing is per
  page/session.
- **The app role cannot alter tables or edit audit rows.** That is intentional; use the master user
  for migrations and never “fix” the audit log.
- **Dates are formatted in UTC.** Field dates are calendar dates, not timestamps.
- **Negative coordinates matter.** The field API validates latitude/longitude separately; don't
  reuse the non-negative metric parser for GPS.
- **CSV export escapes formula prefixes** (`= + - @`) to prevent spreadsheet injection.
- **CSP allows no inline scripts.** Use `public/js/` and data attributes.
- **Do not put beneficiary data or photos into AI prompts.** `src/ai.js` sends only type, giving
  range and message text.
- **Use the Mermaid ERD.** `docs/database/erd.md` matches `schema.sql` (24 tables); the old
  `intex_erd.png` shows 23.

## 13. Where to go next

| Topic | Document |
|---|---|
| System diagrams | [architecture/README.md](architecture/README.md) |
| Every table and column | [data-dictionary.md](data-dictionary.md) |
| Field sync + public JSON API | [api-reference.md](api-reference.md) |
| Operations, deploy, restore | [runbook.md](runbook.md) |
| Security analysis | [threat-model.md](threat-model.md) |
| Privacy and consent rules | [privacy.md](privacy.md) |
| Accessibility | [accessibility.md](accessibility.md) |
| Native Android app | [../android/README.md](../android/README.md) |
| DevOps scripts | [../tools/devops/README.md](../tools/devops/README.md) |
