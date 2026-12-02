# Data dictionary

Every table and view in `db/schema.sql`, with the columns that matter to a maintainer. The schema is
the source of truth — if this page and the SQL disagree, trust the SQL and update this page.

**Source revision:** `5e87637` (`main`) · **Last reviewed:** 2 December 2026

Related: [developer guide](developer-guide.md) · [architecture diagrams](architecture/README.md) ·
[API reference](api-reference.md) · [`db/schema.sql`](../db/schema.sql)

## Conventions

- **24 tables, 2 views.** The ERD image shows 23 tables because it predates `verification_codes`
  (added with staff accounts and two-step sign-in).
- Every table has a surrogate integer primary key (`SERIAL` or a composite primary key on join
  tables). Natural keys get `UNIQUE`.
- Timestamps are `TIMESTAMPTZ`, stored and displayed in UTC. Field entry dates are `DATE` — calendar
  days, not instants.
- Enumerations are `CHECK` constraints, not PostgreSQL enum types, so adding a value is a normal
  migration.
- Foreign keys generally `ON DELETE CASCADE` where the child cannot exist alone (metrics, photos,
  notes); `SET NULL` where history should survive (a story's source entry).
- The application database role cannot `UPDATE` or `DELETE` `audit_log` (see `db/roles.sql`).

## Table groups

| Group | Tables |
|---|---|
| Access control | `sessions`, `staff_users`, `verification_codes` |
| Programme catalogue | `pillars`, `provinces`, `projects`, `businesses`, `university_problems` |
| CRM | `contacts`, `contact_people`, `inquiries`, `inquiry_pillars`, `support_types`, `inquiry_support_types`, `contact_notes`, `ai_overrides` |
| Consent and public content | `consents`, `stories`, `page_versions` |
| Field data | `field_entries`, `entry_metrics`, `photos`, `photo_consents` |
| Accountability | `audit_log` |

## Access control

### `sessions`

Server-side session store used by `connect-session-knex` on RDS so every Beanstalk instance sees the
same sessions.

| Column | Type | Notes |
|---|---|---|
| `sid` | `VARCHAR(255)` PK | Session id from the cookie |
| `sess` | `JSON` NOT NULL | Serialised session (`user`, `pendingCode`, CSRF token, drafts) |
| `expired` | `TIMESTAMPTZ` NOT NULL | Indexed; expired rows are cleared by the store |

### `staff_users`

Staff accounts for the admin site and field app. There are only two roles: `admin` and `editor`.

| Column | Type | Notes |
|---|---|---|
| `user_id` | `SERIAL` PK | |
| `email` | `VARCHAR(255)` UNIQUE NOT NULL | Lower-cased by the app before lookup |
| `full_name` | `VARCHAR(120)` NOT NULL | Shown in the admin UI and audit log |
| `role` | `VARCHAR(10)` NOT NULL | `CHECK (role IN ('admin','editor'))`. No `viewer` role — migration 002 removed it |
| `password_hash` | `VARCHAR(100)` NOT NULL | bcrypt, cost 12; minimum password length 12 |
| `is_active` | `BOOLEAN` NOT NULL default `TRUE` | Re-read on every request, so deactivation takes effect immediately |
| `created_at` | `TIMESTAMPTZ` NOT NULL default `NOW()` | |
| `phone` | `VARCHAR(30)` | E.164 (`+` and digits); required when `mfa_method = 'sms'` |
| `mfa_method` | `VARCHAR(5)` NOT NULL default `'email'` | `CHECK (mfa_method IN ('email','sms'))` |
| `contact_verified_at` | `TIMESTAMPTZ` | Set when a sign-up code is confirmed |
| `approval_status` | `VARCHAR(10)` NOT NULL default `'approved'` | `pending`, `approved`, `rejected`. Self sign-ups start pending |
| `approved_by` | `INT` → `staff_users.user_id` | Admin who approved the account |
| `approved_at` | `TIMESTAMPTZ` | |

Table check: `mfa_method = 'email' OR phone IS NOT NULL`.

### `verification_codes`

One-time 6-digit codes for sign-up verification and two-step sign-in. Only a keyed hash is stored:
`HMAC-SHA256(SESSION_SECRET, code_id + ":" + code)`.

| Column | Type | Notes |
|---|---|---|
| `code_id` | `SERIAL` PK | Part of the HMAC input |
| `user_id` | `INT` → `staff_users` ON DELETE CASCADE | Indexed with `purpose` |
| `purpose` | `VARCHAR(10)` | `signup` or `login` |
| `channel` | `VARCHAR(5)` | `email` or `sms` |
| `code_hash` | `VARCHAR(64)` | 64 hex characters |
| `attempts` | `INT` default 0 | Capped at 5 by the app |
| `expires_at` | `TIMESTAMPTZ` | 10 minutes after issue |
| `used_at` | `TIMESTAMPTZ` | Set once consumed |
| `created_at` | `TIMESTAMPTZ` default `NOW()` | |

## Programme catalogue

### `pillars`

The three pillars of SRCA's work. Values are seeded (education, basic needs, jobs).

| Column | Type | Notes |
|---|---|---|
| `pillar_id` | `SERIAL` PK | |
| `slug` | `VARCHAR(30)` UNIQUE NOT NULL | Used in URLs and public views (`education`, `basic-needs`, `jobs`) |
| `name` | `VARCHAR(60)` NOT NULL | Display name |
| `goal` | `TEXT` NOT NULL | Goal statement |

### `provinces`

| Column | Type | Notes |
|---|---|---|
| `province_id` | `SERIAL` PK | |
| `name` | `VARCHAR(60)` UNIQUE NOT NULL | Solomon Islands province |

### `projects`

Anything on the impact map: a school programme, water station, business, etc.

| Column | Type | Notes |
|---|---|---|
| `project_id` | `SERIAL` PK | |
| `name` | `VARCHAR(120)` UNIQUE NOT NULL | |
| `pillar_id` | `INT` → `pillars` NOT NULL | |
| `province_id` | `INT` → `provinces` NOT NULL | |
| `latitude` | `NUMERIC(8,5)` NOT NULL | Negative in Solomon Islands — do not clamp to ≥ 0 |
| `longitude` | `NUMERIC(8,5)` NOT NULL | |
| `summary` | `TEXT` NOT NULL | Public description |
| `started_on` | `DATE` NOT NULL | |
| `is_active` | `BOOLEAN` NOT NULL default `TRUE` | Inactive projects disappear from the map and field picker |

### `businesses`

Extra facts only businesses have. Shares the project's key (1:1).

| Column | Type | Notes |
|---|---|---|
| `project_id` | `INT` PK → `projects` ON DELETE CASCADE | |
| `what_it_does` | `TEXT` NOT NULL | |
| `monthly_cost_to_run` | `NUMERIC(10,2)` NOT NULL | `CHECK >= 0`, in SBD |

### `university_problems`

The project board offered to university teams.

| Column | Type | Notes |
|---|---|---|
| `problem_id` | `SERIAL` PK | |
| `title` | `VARCHAR(160)` NOT NULL | |
| `pillar_id` | `INT` → `pillars` NOT NULL | |
| `description` | `TEXT` NOT NULL | |
| `funding_usd` | `NUMERIC(10,2)` NOT NULL default 0 | |
| `status` | `VARCHAR(12)` NOT NULL default `'open'` | `open`, `in progress`, `closed` |

## CRM

### `contacts`

One row per person or organisation. Matched by email so repeat submitters merge into one record.

| Column | Type | Notes |
|---|---|---|
| `contact_id` | `SERIAL` PK | |
| `full_name` | `VARCHAR(120)` NOT NULL | |
| `email` | `VARCHAR(255)` UNIQUE NOT NULL | Merge key for repeat submissions |
| `phone` | `VARCHAR(40)` | |
| `organization` | `VARCHAR(160)` | |
| `org_role` | `VARCHAR(120)` | |
| `country` | `VARCHAR(60)` NOT NULL | Forms store `'Not provided'` when blank |
| `state_region` | `VARCHAR(60)` | |
| `contact_type` | `VARCHAR(20)` NOT NULL | `donor`, `funder`, `university`, `business`, `volunteer`, `other` |
| `status` | `VARCHAR(20)` NOT NULL default `'New'` | `New`, `Contacted`, `In conversation`, `Partner/Donor`, `Closed` |
| `owner_user_id` | `INT` → `staff_users` | Staff owner |
| `newsletter_opt_in` | `BOOLEAN` NOT NULL default `FALSE` | |
| `list_as_partner` | `BOOLEAN` NOT NULL default `FALSE` | Consent to be named publicly |
| `created_at` | `TIMESTAMPTZ` NOT NULL default `NOW()` | Indexed by `status` |

### `contact_people`

Additional people at a contact's organisation.

| Column | Type | Notes |
|---|---|---|
| `person_id` | `SERIAL` PK | |
| `contact_id` | `INT` → `contacts` ON DELETE CASCADE | |
| `full_name` | `VARCHAR(120)` NOT NULL | |
| `email` | `VARCHAR(255)` | |
| `phone` | `VARCHAR(40)` | |
| `org_role` | `VARCHAR(120)` | |

### `inquiries`

One row per form submission. AI suggestions live beside the message; staff make the decision.

| Column | Type | Notes |
|---|---|---|
| `inquiry_id` | `SERIAL` PK | |
| `contact_id` | `INT` → `contacts` ON DELETE CASCADE | |
| `inquiry_type` | `VARCHAR(20)` NOT NULL | `donor`, `funder`, `university`, `business`, `volunteer`, `other`, `general` |
| `message` | `TEXT` NOT NULL | |
| `giving_range` | `VARCHAR(30)` | Optional giving band |
| `university_program` | `VARCHAR(160)` | Optional |
| `source_page` | `VARCHAR(200)` NOT NULL | Where the form was submitted |
| `consent_to_contact` | `BOOLEAN` NOT NULL | `CHECK (consent_to_contact)` — the database rejects a false value |
| `received_at` | `TIMESTAMPTZ` NOT NULL default `NOW()` | Indexed |
| `first_response_at` | `TIMESTAMPTZ` | First staff reply |
| `is_spam` | `BOOLEAN` NOT NULL default `FALSE` | Staff or rule flag |
| `ai_value` | `VARCHAR(10)` | `high`, `medium`, `low` |
| `ai_owner_user_id` | `INT` → `staff_users` | Suggested owner |
| `ai_draft_reply` | `TEXT` | Suggested reply; never sent automatically |

### `inquiry_pillars`

Many-to-many between inquiries and pillars.

| Column | Type | Notes |
|---|---|---|
| `inquiry_id` | `INT` → `inquiries` ON DELETE CASCADE | Composite PK |
| `pillar_id` | `INT` → `pillars` | Composite PK |

### `support_types`

Lookup for how a contact wants to help.

| Column | Type | Notes |
|---|---|---|
| `support_type_id` | `SERIAL` PK | |
| `name` | `VARCHAR(40)` UNIQUE NOT NULL | |

### `inquiry_support_types`

| Column | Type | Notes |
|---|---|---|
| `inquiry_id` | `INT` → `inquiries` ON DELETE CASCADE | Composite PK |
| `support_type_id` | `INT` → `support_types` | Composite PK |

### `contact_notes`

Internal notes on a contact. Never shown publicly.

| Column | Type | Notes |
|---|---|---|
| `note_id` | `SERIAL` PK | |
| `contact_id` | `INT` → `contacts` ON DELETE CASCADE | |
| `user_id` | `INT` → `staff_users` | Author; null if the account was deleted |
| `body` | `TEXT` NOT NULL | |
| `created_at` | `TIMESTAMPTZ` NOT NULL default `NOW()` | |

### `ai_overrides`

Logged whenever staff change an AI suggestion, so AI accuracy can be measured.

| Column | Type | Notes |
|---|---|---|
| `override_id` | `SERIAL` PK | |
| `inquiry_id` | `INT` → `inquiries` ON DELETE CASCADE | |
| `field_name` | `VARCHAR(30)` NOT NULL | e.g. `ai_value`, `ai_owner_user_id` |
| `ai_value` | `VARCHAR(60)` | What the model suggested |
| `staff_value` | `VARCHAR(60)` | What staff chose |
| `user_id` | `INT` → `staff_users` | |
| `created_at` | `TIMESTAMPTZ` NOT NULL default `NOW()` | |

## Consent and public content

### `consents`

Consent from a person shown in a photo or story. Withdrawing sets `withdrawn_at`; every linked item
then stops being public.

| Column | Type | Notes |
|---|---|---|
| `consent_id` | `SERIAL` PK | |
| `person_name` | `VARCHAR(120)` NOT NULL | |
| `is_minor` | `BOOLEAN` NOT NULL default `FALSE` | |
| `guardian_name` | `VARCHAR(120)` | Required when `is_minor` (table check) |
| `given_on` | `DATE` NOT NULL | |
| `recorded_by` | `INT` → `staff_users` | |
| `withdrawn_at` | `TIMESTAMPTZ` | Non-null = withdrawn; public queries filter it out |

Table check: `NOT is_minor OR guardian_name IS NOT NULL`.

### `stories`

Public success stories. A story needs a consent record and cannot publish without one.

| Column | Type | Notes |
|---|---|---|
| `story_id` | `SERIAL` PK | |
| `entry_id` | `INT` → `field_entries` ON DELETE SET NULL | Optional source entry |
| `project_id` | `INT` → `projects` NOT NULL | |
| `consent_id` | `INT` → `consents` NOT NULL | |
| `title` | `VARCHAR(160)` NOT NULL | |
| `body` | `TEXT` NOT NULL | |
| `status` | `VARCHAR(10)` NOT NULL default `'draft'` | `draft`, `published` |
| `published_at` | `TIMESTAMPTZ` | |

Public queries join `consents` and require `status = 'published'` and `withdrawn_at IS NULL`.

### `page_versions`

Editable public page text. Every save is a new row; only one published version per page.

| Column | Type | Notes |
|---|---|---|
| `version_id` | `SERIAL` PK | |
| `page_slug` | `VARCHAR(40)` NOT NULL | Section key from `src/site-content.js` |
| `title` | `VARCHAR(160)` NOT NULL | |
| `body` | `TEXT` NOT NULL | JSON or structured text depending on the section |
| `status` | `VARCHAR(10)` NOT NULL default `'draft'` | `draft`, `published`, `archived` |
| `created_by` | `INT` → `staff_users` | |
| `created_at` | `TIMESTAMPTZ` NOT NULL default `NOW()` | |
| `published_by` | `INT` → `staff_users` | |
| `published_at` | `TIMESTAMPTZ` | |

Partial unique index `one_published_version` on `page_slug WHERE status = 'published'` guarantees at
most one live version per page.

## Field data

### `field_entries`

Offline field app entries. `client_uuid` is generated on the phone so a retried sync never
duplicates.

| Column | Type | Notes |
|---|---|---|
| `entry_id` | `SERIAL` PK | |
| `client_uuid` | `UUID` UNIQUE NOT NULL | Phone-generated idempotency key |
| `project_id` | `INT` → `projects` NOT NULL | |
| `entry_type` | `VARCHAR(20)` NOT NULL | `visit`, `people served`, `business metrics`, `story` |
| `entry_date` | `DATE` NOT NULL | Calendar date |
| `latitude` | `NUMERIC(8,5)` | Optional GPS; may be negative |
| `longitude` | `NUMERIC(8,5)` | Optional GPS |
| `note` | `TEXT` | Free text, app-capped at 2,000 characters |
| `recorded_by` | `INT` → `staff_users` | |
| `review_status` | `VARCHAR(10)` NOT NULL default `'pending'` | `pending`, `approved`, `rejected`. Indexed |
| `reviewed_by` | `INT` → `staff_users` | |
| `reviewed_at` | `TIMESTAMPTZ` | |
| `version` | `INT` NOT NULL default 1 | Incremented on each accepted edit; used for optimistic locking |
| `conflict_of` | `INT` → `field_entries` | Set when a stale phone edit is stored alongside the office copy |
| `created_at` | `TIMESTAMPTZ` NOT NULL default `NOW()` | |

### `entry_metrics`

Numbers attached to an entry (1:1). Which columns matter depends on `entry_type`.

| Column | Type | Notes |
|---|---|---|
| `entry_id` | `INT` PK → `field_entries` ON DELETE CASCADE | |
| `people_served` | `INT` | `CHECK >= 0` |
| `employees` | `INT` | `CHECK >= 0` |
| `hours_worked` | `NUMERIC(7,1)` | `CHECK >= 0` |
| `monthly_revenue` | `NUMERIC(12,2)` | `CHECK >= 0` |

### `photos`

Photos are resized on the phone (max 1280 px, JPEG) before upload, then stored as bytes.

| Column | Type | Notes |
|---|---|---|
| `photo_id` | `SERIAL` PK | |
| `client_uuid` | `UUID` UNIQUE NOT NULL | Idempotency key; re-sent uploads are ignored |
| `entry_id` | `INT` → `field_entries` ON DELETE CASCADE | |
| `mime_type` | `VARCHAR(30)` NOT NULL | `image/jpeg`, `image/webp`, `image/png` |
| `image_data` | `BYTEA` NOT NULL | Max 1.5 MB decoded |
| `caption` | `VARCHAR(300)` | Staff-editable |
| `created_at` | `TIMESTAMPTZ` NOT NULL default `NOW()` | |

### `photo_consents`

One row per person shown in a photo. A photo is public only if it has at least one consent and none
of them is withdrawn.

| Column | Type | Notes |
|---|---|---|
| `photo_id` | `INT` → `photos` ON DELETE CASCADE | Composite PK |
| `consent_id` | `INT` → `consents` | Composite PK |

## Accountability

### `audit_log`

Who changed or exported what, and when. Append-only for the application role: `db/roles.sql` revokes
`UPDATE` and `DELETE`.

| Column | Type | Notes |
|---|---|---|
| `audit_id` | `SERIAL` PK | |
| `user_id` | `INT` → `staff_users` | Null for system actions |
| `actor_name` | `VARCHAR(120)` | Snapshot of the name, so the entry survives account deletion |
| `action` | `VARCHAR(40)` NOT NULL | e.g. `login`, `export_csv`, `field_sync`, `publish_page` |
| `entity` | `VARCHAR(40)` NOT NULL | e.g. `staff_user`, `contact`, `field_entry` |
| `entity_id` | `VARCHAR(40)` | Stored as text so it can hold UUIDs or integers |
| `detail` | `TEXT` | Short human note. **Never put personal data here** |
| `created_at` | `TIMESTAMPTZ` NOT NULL default `NOW()` | |

## Views

### `public_results`

Headline numbers for the public site, calculated from **approved** field entries only.

| Output | Meaning |
|---|---|
| `students_supported` | Sum of `people_served` on approved education entries |
| `water_shelter_sites` | Distinct approved basic-needs projects |
| `people_with_water` | Sum of `people_served` on approved basic-needs entries |
| `businesses_reporting` | Distinct approved jobs projects |
| `as_of` | Latest `reviewed_at` among approved entries |

`COALESCE(..., 0)` keeps the page sensible when there is no data yet.

### `business_latest`

Latest approved `business metrics` entry per business, using `DISTINCT ON (project_id)` ordered by
`entry_date DESC`. Reports current employees, hours and revenue — not a running sum.

## Changing the schema

1. Edit `db/schema.sql` for fresh installs.
2. Add a numbered, re-runnable file in `db/migrations/` (`IF NOT EXISTS`, guarded `DO $$` blocks).
   Migrations 001–003 show the pattern.
3. Update `db/seed.sql` only if sample data should include it.
4. Update this dictionary (and the ERD if the table list changes).
5. Test locally, snapshot RDS if existing rows change, then `npm run db:migrate` with the master
   user before deploying the app.
