-- SRCA database schema (PostgreSQL 15+), normalized to 3NF.
-- Run order: schema.sql, then seed.sql, then (on RDS only) roles.sql.
-- Every table uses a surrogate integer key; natural keys get UNIQUE constraints.

DROP TABLE IF EXISTS audit_log, page_versions, stories, photo_consents, photos, consents, entry_metrics,
  field_entries, ai_overrides, contact_notes, inquiry_support_types, support_types,
  inquiry_pillars, inquiries, contact_people, contacts, university_problems, businesses,
  projects, provinces, pillars, verification_codes, staff_users, sessions CASCADE;

-- Staff login sessions (used by connect-session-knex so every server behind the load balancer shares them).
CREATE TABLE sessions (
  sid     VARCHAR(255) PRIMARY KEY,
  sess    JSON NOT NULL,
  expired TIMESTAMPTZ NOT NULL
);
CREATE INDEX sessions_expired_idx ON sessions (expired);

-- Staff who log in to the admin site. Role decides what they can do.
CREATE TABLE staff_users (
  user_id        SERIAL PRIMARY KEY,
  email          VARCHAR(255) NOT NULL UNIQUE,
  full_name      VARCHAR(120) NOT NULL,
  role           VARCHAR(10)  NOT NULL CHECK (role IN ('admin','editor','field')), -- editor is shown as "Board"
  password_hash  VARCHAR(100) NOT NULL,
  is_active      BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  -- Two-step sign-in: a one-time code goes to this person's email or phone (SMS) every time they sign in.
  phone                VARCHAR(30),
  mfa_method           VARCHAR(5)   NOT NULL DEFAULT 'email' CHECK (mfa_method IN ('email','sms')),
  contact_verified_at  TIMESTAMPTZ,
  -- Self sign-up requests start as 'pending' and can't sign in until an admin approves them.
  approval_status      VARCHAR(10)  NOT NULL DEFAULT 'approved' CHECK (approval_status IN ('pending','approved','rejected')),
  approved_by          INT REFERENCES staff_users(user_id),
  approved_at          TIMESTAMPTZ,
  CHECK (mfa_method = 'email' OR phone IS NOT NULL)
);

-- One-time 6-digit codes for confirming a new account's email/phone and for two-step sign-in.
-- Only a keyed hash of the code is stored. Codes expire after 10 minutes and allow 5 tries.
CREATE TABLE verification_codes (
  code_id     SERIAL PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES staff_users(user_id) ON DELETE CASCADE,
  purpose     VARCHAR(10) NOT NULL CHECK (purpose IN ('signup','login')),
  channel     VARCHAR(5)  NOT NULL CHECK (channel IN ('email','sms')),
  code_hash   VARCHAR(64) NOT NULL,
  attempts    INT         NOT NULL DEFAULT 0,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX verification_codes_user_idx ON verification_codes (user_id, purpose);

-- The three pillars of SRCA's work.
CREATE TABLE pillars (
  pillar_id  SERIAL PRIMARY KEY,
  slug       VARCHAR(30)  NOT NULL UNIQUE,
  name       VARCHAR(60)  NOT NULL,
  goal       TEXT         NOT NULL
);

CREATE TABLE provinces (
  province_id SERIAL PRIMARY KEY,
  name        VARCHAR(60) NOT NULL UNIQUE
);

-- A project is anything shown on the impact map: a school program, a water station, a business.
CREATE TABLE projects (
  project_id   SERIAL PRIMARY KEY,
  name         VARCHAR(120) NOT NULL UNIQUE,
  pillar_id    INT NOT NULL REFERENCES pillars(pillar_id),
  province_id  INT NOT NULL REFERENCES provinces(province_id),
  latitude     NUMERIC(8,5) NOT NULL,
  longitude    NUMERIC(8,5) NOT NULL,
  summary      TEXT NOT NULL,
  started_on   DATE NOT NULL,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE
);

-- Extra facts only businesses have (1:1 with projects).
CREATE TABLE businesses (
  project_id              INT PRIMARY KEY REFERENCES projects(project_id) ON DELETE CASCADE,
  what_it_does            TEXT NOT NULL,
  monthly_cost_to_run     NUMERIC(10,2) NOT NULL CHECK (monthly_cost_to_run >= 0)
);

-- Open problems for university student teams (project board).
CREATE TABLE university_problems (
  problem_id   SERIAL PRIMARY KEY,
  title        VARCHAR(160) NOT NULL,
  pillar_id    INT NOT NULL REFERENCES pillars(pillar_id),
  description  TEXT NOT NULL,
  funding_usd  NUMERIC(10,2) NOT NULL DEFAULT 0,
  status       VARCHAR(12) NOT NULL DEFAULT 'open' CHECK (status IN ('open','in progress','closed'))
);

-- Lite CRM: one row per person or organization, matched by email so repeat submitters merge.
CREATE TABLE contacts (
  contact_id       SERIAL PRIMARY KEY,
  full_name        VARCHAR(120) NOT NULL,
  email            VARCHAR(255) NOT NULL UNIQUE,
  phone            VARCHAR(40),
  organization     VARCHAR(160),
  org_role         VARCHAR(120),
  country          VARCHAR(60)  NOT NULL,
  state_region     VARCHAR(60),
  contact_type     VARCHAR(20)  NOT NULL CHECK (contact_type IN ('donor','funder','university','business','volunteer','other')),
  status           VARCHAR(20)  NOT NULL DEFAULT 'New' CHECK (status IN ('New','Contacted','In conversation','Partner/Donor','Closed')),
  owner_user_id    INT REFERENCES staff_users(user_id),
  newsletter_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  list_as_partner  BOOLEAN NOT NULL DEFAULT FALSE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Additional people at a contact's organization.
CREATE TABLE contact_people (
  person_id   SERIAL PRIMARY KEY,
  contact_id  INT NOT NULL REFERENCES contacts(contact_id) ON DELETE CASCADE,
  full_name   VARCHAR(120) NOT NULL,
  email       VARCHAR(255),
  phone       VARCHAR(40),
  org_role    VARCHAR(120)
);

-- Each form submission. AI suggestions are stored beside it; staff decide.
CREATE TABLE inquiries (
  inquiry_id         SERIAL PRIMARY KEY,
  contact_id         INT NOT NULL REFERENCES contacts(contact_id) ON DELETE CASCADE,
  inquiry_type       VARCHAR(20) NOT NULL CHECK (inquiry_type IN ('donor','funder','university','business','volunteer','other','general')),
  message            TEXT NOT NULL,
  giving_range       VARCHAR(30),
  university_program VARCHAR(160),
  source_page        VARCHAR(200) NOT NULL,
  consent_to_contact BOOLEAN NOT NULL CHECK (consent_to_contact),
  received_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  first_response_at  TIMESTAMPTZ,
  is_spam            BOOLEAN NOT NULL DEFAULT FALSE,
  ai_spam            BOOLEAN,
  spam_reviewed      BOOLEAN NOT NULL DEFAULT FALSE,
  ai_inquiry_type    VARCHAR(20),
  ai_pillar_slugs    JSONB,
  ai_source          VARCHAR(10),
  reply_source       VARCHAR(10),
  ai_value           VARCHAR(10) CHECK (ai_value IN ('high','medium','low')),
  staff_value        VARCHAR(10) CHECK (staff_value IN ('high','medium','low')),
  ai_owner_user_id   INT REFERENCES staff_users(user_id),
  ai_draft_reply     TEXT
);

CREATE TABLE inquiry_pillars (
  inquiry_id INT NOT NULL REFERENCES inquiries(inquiry_id) ON DELETE CASCADE,
  pillar_id  INT NOT NULL REFERENCES pillars(pillar_id),
  PRIMARY KEY (inquiry_id, pillar_id)
);

CREATE TABLE support_types (
  support_type_id SERIAL PRIMARY KEY,
  name            VARCHAR(40) NOT NULL UNIQUE
);

CREATE TABLE inquiry_support_types (
  inquiry_id      INT NOT NULL REFERENCES inquiries(inquiry_id) ON DELETE CASCADE,
  support_type_id INT NOT NULL REFERENCES support_types(support_type_id),
  PRIMARY KEY (inquiry_id, support_type_id)
);

CREATE TABLE contact_notes (
  note_id     SERIAL PRIMARY KEY,
  contact_id  INT NOT NULL REFERENCES contacts(contact_id) ON DELETE CASCADE,
  user_id     INT REFERENCES staff_users(user_id),
  body        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Logged whenever staff change an AI suggestion, so we can measure AI accuracy.
CREATE TABLE ai_overrides (
  override_id  SERIAL PRIMARY KEY,
  inquiry_id   INT NOT NULL REFERENCES inquiries(inquiry_id) ON DELETE CASCADE,
  field_name   VARCHAR(30) NOT NULL,
  ai_value     VARCHAR(60),
  staff_value  VARCHAR(60),
  user_id      INT REFERENCES staff_users(user_id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Consent from a person shown in a photo or story. Withdrawing hides every linked item.
CREATE TABLE consents (
  consent_id     SERIAL PRIMARY KEY,
  person_name    VARCHAR(120) NOT NULL,
  is_minor       BOOLEAN NOT NULL DEFAULT FALSE,
  guardian_name  VARCHAR(120),
  given_on       DATE NOT NULL,
  recorded_by    INT REFERENCES staff_users(user_id),
  withdrawn_at   TIMESTAMPTZ,
  CHECK (NOT is_minor OR guardian_name IS NOT NULL)
);

-- Field app entries. client_uuid is made on the phone so a retried sync never duplicates.
CREATE TABLE field_entries (
  entry_id       SERIAL PRIMARY KEY,
  client_uuid    UUID NOT NULL UNIQUE,
  project_id     INT NOT NULL REFERENCES projects(project_id),
  entry_type     VARCHAR(20) NOT NULL CHECK (entry_type IN ('visit','people served','business metrics','story')),
  entry_date     DATE NOT NULL,
  latitude       NUMERIC(8,5),
  longitude      NUMERIC(8,5),
  note           TEXT,
  recorded_by    INT REFERENCES staff_users(user_id),
  review_status  VARCHAR(10) NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending','approved','rejected')),
  reviewed_by    INT REFERENCES staff_users(user_id),
  reviewed_at    TIMESTAMPTZ,
  version        INT NOT NULL DEFAULT 1,
  conflict_of    INT REFERENCES field_entries(entry_id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Numbers attached to an entry (1:1, only for entry types that have numbers).
CREATE TABLE entry_metrics (
  entry_id         INT PRIMARY KEY REFERENCES field_entries(entry_id) ON DELETE CASCADE,
  people_served    INT CHECK (people_served >= 0),
  employees        INT CHECK (employees >= 0),
  hours_worked     NUMERIC(7,1) CHECK (hours_worked >= 0),
  monthly_revenue  NUMERIC(12,2) CHECK (monthly_revenue >= 0)
);

-- Photos are resized on the phone before upload (max 1280px, JPEG), so they stay small.
CREATE TABLE photos (
  photo_id     SERIAL PRIMARY KEY,
  client_uuid  UUID NOT NULL UNIQUE,
  entry_id     INT NOT NULL REFERENCES field_entries(entry_id) ON DELETE CASCADE,
  mime_type    VARCHAR(30) NOT NULL,
  image_data   BYTEA NOT NULL,
  caption      VARCHAR(300),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One row per person shown in a photo (a photo can show several people).
-- A photo is public only if it has at least one consent and none of them is withdrawn.
CREATE TABLE photo_consents (
  photo_id    INT NOT NULL REFERENCES photos(photo_id) ON DELETE CASCADE,
  consent_id  INT NOT NULL REFERENCES consents(consent_id),
  PRIMARY KEY (photo_id, consent_id)
);

CREATE TABLE stories (
  story_id      SERIAL PRIMARY KEY,
  entry_id      INT REFERENCES field_entries(entry_id) ON DELETE SET NULL,
  project_id    INT NOT NULL REFERENCES projects(project_id),
  consent_id    INT NOT NULL REFERENCES consents(consent_id),
  title         VARCHAR(160) NOT NULL,
  body          TEXT NOT NULL,
  status        VARCHAR(10) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  published_at  TIMESTAMPTZ
);

-- Editable public page text. Every save is a new version; only one published version per page.
CREATE TABLE page_versions (
  version_id    SERIAL PRIMARY KEY,
  page_slug     VARCHAR(40) NOT NULL,
  title         VARCHAR(160) NOT NULL,
  body          TEXT NOT NULL,
  status        VARCHAR(10) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  created_by    INT REFERENCES staff_users(user_id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  published_by  INT REFERENCES staff_users(user_id),
  published_at  TIMESTAMPTZ
);
CREATE UNIQUE INDEX one_published_version ON page_versions(page_slug) WHERE status = 'published';

-- Who changed or exported what, and when.
CREATE TABLE audit_log (
  audit_id    SERIAL PRIMARY KEY,
  user_id     INT REFERENCES staff_users(user_id) ON DELETE SET NULL, -- actor_name keeps the name after an account is deleted
  actor_name  VARCHAR(120),
  action      VARCHAR(40) NOT NULL,
  entity      VARCHAR(40) NOT NULL,
  entity_id   VARCHAR(40),
  detail      TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_inquiries_received ON inquiries(received_at);
CREATE INDEX idx_entries_status ON field_entries(review_status);
CREATE INDEX idx_contacts_status ON contacts(status);

-- Public results are calculated from APPROVED entries only, never typed in.
CREATE OR REPLACE VIEW public_results AS
SELECT
  COALESCE(SUM(m.people_served) FILTER (WHERE p.slug = 'education'), 0)              AS students_supported,
  COUNT(DISTINCT e.project_id)  FILTER (WHERE p.slug = 'basic-needs')                 AS water_shelter_sites,
  COALESCE(SUM(m.people_served) FILTER (WHERE p.slug = 'basic-needs'), 0)            AS people_with_water,
  COUNT(DISTINCT e.project_id)  FILTER (WHERE p.slug = 'jobs')                        AS businesses_reporting,
  MAX(e.reviewed_at)                                                                 AS as_of
FROM field_entries e
JOIN projects pr ON pr.project_id = e.project_id
JOIN pillars p   ON p.pillar_id = pr.pillar_id
LEFT JOIN entry_metrics m ON m.entry_id = e.entry_id
WHERE e.review_status = 'approved';

-- Latest approved staff count per business (people employed now, not a running sum).
CREATE OR REPLACE VIEW business_latest AS
SELECT DISTINCT ON (e.project_id)
  e.project_id, m.employees, m.hours_worked, m.monthly_revenue, e.entry_date
FROM field_entries e
JOIN entry_metrics m ON m.entry_id = e.entry_id
WHERE e.review_status = 'approved' AND e.entry_type = 'business metrics'
ORDER BY e.project_id, e.entry_date DESC;
