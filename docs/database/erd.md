# Entity relationship diagram (ERD)

Generated from `db/schema.sql` on December 2, 2026: **24 tables, 33 relationships**, plus the views `public_results` and `business_latest` (not drawn).
It replaces `intex_erd.png` (23 tables), which predates two-step sign-in (`verification_codes`, new `staff_users` columns), viewer removal and the AI inquiry columns.

**How to read it**
- Each box lists `type column`, with `PK` (primary key), `FK` (foreign key) and `"nullable"` (optional) marked. `varchar_120` means `VARCHAR(120)`.
- Lines use crow's-foot notation. The parent end is `||` (exactly one) when the foreign key is required, or `|o` (zero or one) when it is optional. The child end is `o{` (zero or many), or `o|` (zero or one) for one-to-one tables such as `businesses` and `entry_metrics`.

**Matches production.** The production RDS database was created on Dec 1 from `db/schema.sql` at commit `935e066`, then received `db/migrations/001`–`004` on Dec 2. Rebuilding that history in a scratch PostgreSQL and comparing it with today's `db/schema.sql` gives identical results: all 307 columns, constraints, indexes and views match, with nothing missing on either side.

To regenerate after a schema change, run `npm start` locally to confirm `db/schema.sql` loads, then rebuild this diagram from the database catalog (columns, primary keys, foreign keys).

```mermaid
erDiagram
  ai_overrides {
    integer override_id PK
    integer inquiry_id FK
    varchar_30 field_name
    varchar_60 ai_value "nullable"
    varchar_60 staff_value "nullable"
    integer user_id FK "nullable"
    timestamptz created_at
  }
  audit_log {
    integer audit_id PK
    integer user_id FK "nullable"
    varchar_120 actor_name "nullable"
    varchar_40 action
    varchar_40 entity
    varchar_40 entity_id "nullable"
    text detail "nullable"
    timestamptz created_at
  }
  businesses {
    integer project_id PK,FK
    text what_it_does
    numeric monthly_cost_to_run
  }
  consents {
    integer consent_id PK
    varchar_120 person_name
    boolean is_minor
    varchar_120 guardian_name "nullable"
    date given_on
    integer recorded_by FK "nullable"
    timestamptz withdrawn_at "nullable"
  }
  contact_notes {
    integer note_id PK
    integer contact_id FK
    integer user_id FK "nullable"
    text body
    timestamptz created_at
  }
  contact_people {
    integer person_id PK
    integer contact_id FK
    varchar_120 full_name
    varchar_255 email "nullable"
    varchar_40 phone "nullable"
    varchar_120 org_role "nullable"
  }
  contacts {
    integer contact_id PK
    varchar_120 full_name
    varchar_255 email
    varchar_40 phone "nullable"
    varchar_160 organization "nullable"
    varchar_120 org_role "nullable"
    varchar_60 country
    varchar_60 state_region "nullable"
    varchar_20 contact_type
    varchar_20 status
    integer owner_user_id FK "nullable"
    boolean newsletter_opt_in
    boolean list_as_partner
    timestamptz created_at
  }
  entry_metrics {
    integer entry_id PK,FK
    integer people_served "nullable"
    integer employees "nullable"
    numeric hours_worked "nullable"
    numeric monthly_revenue "nullable"
  }
  field_entries {
    integer entry_id PK
    uuid client_uuid
    integer project_id FK
    varchar_20 entry_type
    date entry_date
    numeric latitude "nullable"
    numeric longitude "nullable"
    text note "nullable"
    integer recorded_by FK "nullable"
    varchar_10 review_status
    integer reviewed_by FK "nullable"
    timestamptz reviewed_at "nullable"
    integer version
    integer conflict_of FK "nullable"
    timestamptz created_at
  }
  inquiries {
    integer inquiry_id PK
    integer contact_id FK
    varchar_20 inquiry_type
    text message
    varchar_30 giving_range "nullable"
    varchar_160 university_program "nullable"
    varchar_200 source_page
    boolean consent_to_contact
    timestamptz received_at
    timestamptz first_response_at "nullable"
    boolean is_spam
    boolean ai_spam "nullable"
    boolean spam_reviewed
    varchar_20 ai_inquiry_type "nullable"
    jsonb ai_pillar_slugs "nullable"
    varchar_10 ai_source "nullable"
    varchar_10 reply_source "nullable"
    varchar_10 ai_value "nullable"
    varchar_10 staff_value "nullable"
    integer ai_owner_user_id FK "nullable"
    text ai_draft_reply "nullable"
  }
  inquiry_pillars {
    integer inquiry_id PK,FK
    integer pillar_id PK,FK
  }
  inquiry_support_types {
    integer inquiry_id PK,FK
    integer support_type_id PK,FK
  }
  page_versions {
    integer version_id PK
    varchar_40 page_slug
    varchar_160 title
    text body
    varchar_10 status
    integer created_by FK "nullable"
    timestamptz created_at
    integer published_by FK "nullable"
    timestamptz published_at "nullable"
  }
  photo_consents {
    integer photo_id PK,FK
    integer consent_id PK,FK
  }
  photos {
    integer photo_id PK
    uuid client_uuid
    integer entry_id FK
    varchar_30 mime_type
    bytea image_data
    varchar_300 caption "nullable"
    timestamptz created_at
  }
  pillars {
    integer pillar_id PK
    varchar_30 slug
    varchar_60 name
    text goal
  }
  projects {
    integer project_id PK
    varchar_120 name
    integer pillar_id FK
    integer province_id FK
    numeric latitude
    numeric longitude
    text summary
    date started_on
    boolean is_active
  }
  provinces {
    integer province_id PK
    varchar_60 name
  }
  sessions {
    varchar_255 sid PK
    json sess
    timestamptz expired
  }
  staff_users {
    integer user_id PK
    varchar_255 email
    varchar_120 full_name
    varchar_10 role
    varchar_100 password_hash
    boolean is_active
    timestamptz created_at
    varchar_30 phone "nullable"
    varchar_5 mfa_method
    timestamptz contact_verified_at "nullable"
    varchar_10 approval_status
    integer approved_by FK "nullable"
    timestamptz approved_at "nullable"
  }
  stories {
    integer story_id PK
    integer entry_id FK "nullable"
    integer project_id FK
    integer consent_id FK
    varchar_160 title
    text body
    varchar_10 status
    timestamptz published_at "nullable"
  }
  support_types {
    integer support_type_id PK
    varchar_40 name
  }
  university_problems {
    integer problem_id PK
    varchar_160 title
    integer pillar_id FK
    text description
    numeric funding_usd
    varchar_12 status
  }
  verification_codes {
    integer code_id PK
    integer user_id FK
    varchar_10 purpose
    varchar_5 channel
    varchar_64 code_hash
    integer attempts
    timestamptz expires_at
    timestamptz used_at "nullable"
    timestamptz created_at
  }
  inquiries ||--o{ ai_overrides : "inquiry_id"
  staff_users |o--o{ ai_overrides : "user_id"
  staff_users |o--o{ audit_log : "user_id"
  projects ||--o| businesses : "project_id"
  staff_users |o--o{ consents : "recorded_by"
  contacts ||--o{ contact_notes : "contact_id"
  staff_users |o--o{ contact_notes : "user_id"
  contacts ||--o{ contact_people : "contact_id"
  staff_users |o--o{ contacts : "owner_user_id"
  field_entries ||--o| entry_metrics : "entry_id"
  field_entries |o--o{ field_entries : "conflict_of"
  projects ||--o{ field_entries : "project_id"
  staff_users |o--o{ field_entries : "recorded_by"
  staff_users |o--o{ field_entries : "reviewed_by"
  staff_users |o--o{ inquiries : "ai_owner_user_id"
  contacts ||--o{ inquiries : "contact_id"
  inquiries ||--o{ inquiry_pillars : "inquiry_id"
  pillars ||--o{ inquiry_pillars : "pillar_id"
  inquiries ||--o{ inquiry_support_types : "inquiry_id"
  support_types ||--o{ inquiry_support_types : "support_type_id"
  staff_users |o--o{ page_versions : "created_by"
  staff_users |o--o{ page_versions : "published_by"
  consents ||--o{ photo_consents : "consent_id"
  photos ||--o{ photo_consents : "photo_id"
  field_entries ||--o{ photos : "entry_id"
  pillars ||--o{ projects : "pillar_id"
  provinces ||--o{ projects : "province_id"
  staff_users |o--o{ staff_users : "approved_by"
  consents ||--o{ stories : "consent_id"
  field_entries |o--o{ stories : "entry_id"
  projects ||--o{ stories : "project_id"
  pillars ||--o{ university_problems : "pillar_id"
  staff_users ||--o{ verification_codes : "user_id"
```
