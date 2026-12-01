# SRCA data flow diagram

Source: `IS-Junior-Core-3-5/Intex` at `origin/main` (`0723d17`, 30 Nov 2026).
This is a **logical** DFD: it shows where data comes from, which process changes it, and which store holds it. For the AWS deployment layout, see [the system architecture](srca-architecture.md).

## Level 0 — context

```mermaid
flowchart LR
  E1["Public visitor<br/>desktop / mobile"]
  E2["SRCA staff<br/>browser → /admin"]
  E3["Field staff<br/>installable PWA → /field"]
  E4["External services<br/>Amazon SES · Anthropic Claude · Open-Meteo"]
  SYS(("SRCA web system<br/>public site · admin · field sync"))

  E1 <-->|"inquiry form / confirmation<br/>page request / HTML"| SYS
  E2 <-->|"credentials / session<br/>CRM actions / records, CSV"| SYS
  E3 <-->|"offline entries, photos / sync acknowledgement"| SYS
  SYS <-->|"AI triage, email, weather"| E4
```

Everything inside `SYS` is decomposed below.

## Level 1 — processes and data stores

![SRCA Level-1 data flow diagram](srca-dfd.svg)

The PNG export is `srca-dfd.png` (2400 px wide).

**Legend:** rectangle = external entity · rounded box = process · cylinder = data store · solid arrow = data flow · dashed arrow = external service or derived view.

## Data dictionary

| ID | Data store | Tables | Written by | Read by |
|---|---|---|---|---|
| **D1** | CRM data | `contacts`, `contact_people`, `contact_notes`, `inquiries`, `inquiry_pillars`, `inquiry_support_types`, `ai_overrides` | P2, P4 | P2, P4 |
| **D2** | Identity | `staff_users`, `sessions` (connect-pg-simple) | P3 | P2, P3 |
| **D3** | Projects & field data | `pillars`, `provinces`, `projects`, `businesses`, `university_problems`, `field_entries`, `entry_metrics`, `photos` | P5, P6 | P1, P5, P6 |
| **D4** | Consent & content | `consents`, `stories`, `page_versions` | P4, P5, P6 | P1, P4, P6 |
| **D5** | Audit trail | `audit_log` (append-only for the app role) | P3, P4, P6 | P4 |
| **D6** | Reporting views | `public_results`, `business_latest` (SQL views) | Derived from D3 | P1 |

## Processes

| ID | Process | Main reads | Main writes |
|---|---|---|---|
| **P1** | Serve public content | D3 projects/businesses, D4 published pages/stories, D6 approved results | None |
| **P2** | Receive & triage inquiry | D2 owner email; E4 AI suggestion | D1 contact, inquiry, pillars, support, AI fields |
| **P3** | Authenticate staff | D2 staff user + role | D2 session; D5 login audit |
| **P4** | Manage CRM & content | D1 inquiries, D4 pages/stories, D5 audit | D1 notes/status/owner, D4 drafts/published pages, D5 audit, E4 email |
| **P5** | Sync field data | D3 existing UUID/version | D3 entries/metrics/photos, D4 consent record |
| **P6** | Review & publish | D3 pending entries, D4 consent status | D3 review status/version, D4 story publish/withdraw, D5 audit |

## Key flows

1. **Public read path.** A browser requests a page → P1 reads only published `page_versions`, consented `stories`/`photos`, projects and businesses, and the `public_results` / `business_latest` views. The views include only `field_entries` with `review_status = 'approved'`.
2. **Inquiry path.** The contact form goes to P2. P2 validates and rate-limits, upserts one `contacts` row by email, inserts the `inquiries` row plus pillar/support links, stores AI triage fields, sends an auto-reply and owner notification through SES, then redirects to `/thanks`.
3. **Authentication path.** Staff submit email and password to P3. P3 verifies against `staff_users`, writes the server-side session, appends a login audit entry, and passes an authorized request to P4.
4. **CRM path.** Staff actions reach P4: notes, status, owner, replies, CSV export, and page drafts. P4 updates D1/D4/D5. CSV exports are audit-logged with the filters used.
5. **Field sync path.** The PWA queues entries and resized photos in IndexedDB. On reconnect, P5 posts one record at a time with a client UUID. An existing UUID is treated as a retry; a version mismatch is stored as a linked conflict record instead of overwriting.
6. **Review and publication path.** P6 approves or rejects field entries. Only approved rows reach D6. A story or photo is public only while its linked consent is live; withdrawal unpublishes every linked item.
7. **Audit path.** P3, P4, and P6 append to `audit_log`. `db/roles.sql` revokes `UPDATE` and `DELETE` on that table from `srca_app`, so the application cannot rewrite history.

## Notes

- **Logical vs physical:** D1–D6 are one PostgreSQL database on RDS, split here by responsibility. The AWS network, load balancer, Beanstalk, and Secrets Manager are in the architecture diagram, not this one.
- **D3 → D6 is dashed** because the reporting tables are SQL views, not a scheduled job or separate warehouse.
- **E4 groups three services.** Anthropic is optional (keyword rules are the fallback), SES only sends when SMTP is configured, and Open-Meteo failure shows “Weather unavailable”.
- **Controls not shown as stores:** CSRF tokens, rate-limit counters, and session cookies are security controls, not business data stores.
- **Consent is data, not just a flag.** `consents` is linked from `photos` and `stories`; the public query filters on `withdrawn_at IS NULL`.

## Files

- `srca-dfd.svg` — Level-1 vector diagram.
- `srca-dfd.png` — Level-1 raster export (2400 px wide).
- `srca-dfd.dot` — Graphviz source.
- `srca-dfd.mmd` — Level-1 Mermaid source.
- `srca-dfd-context.mmd` — Level-0 Mermaid source.
