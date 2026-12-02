# SR&C diagrams

These are the final diagrams from the team's FigJam board. They match the code on `main`. The ERD
was exported before `verification_codes` was added, so it shows 23 of the 24 tables in
`db/schema.sql`; see the [data dictionary](../data-dictionary.md) for the current list.

| Diagram | File |
|---|---|
| ERD (23 tables; `schema.sql` now has 24) | [`/intex_erd.png`](../../intex_erd.png) |
| System architecture | [`srca-architecture.png`](srca-architecture.png) |
| Level 1 data flow | [`srca-dfd.png`](srca-dfd.png) |
| Normalization steps (UNF → 3NF → surrogate keys) | [`../database/intex_database.xlsx`](../database/intex_database.xlsx) |

## ERD

![SR&C ERD](../../intex_erd.png)

## System architecture

![SR&C system architecture](srca-architecture.png)

The AWS layout is the target deployment described in the root `README.md`.

## Level 1 data flow

![SR&C Level 1 data flow](srca-dfd.png)

The data flow diagram is logical. D1 to D5 are one PostgreSQL database on RDS, split by responsibility:

| Store | Tables |
|---|---|
| D1 Contacts & Inquiries | `contacts`, `contact_people`, `contact_notes`, `inquiries`, `inquiry_pillars`, `inquiry_support_types`, `support_types`, `ai_overrides` |
| D2 Staff Accounts | `staff_users`, `verification_codes`, `sessions` |
| D3 Projects & Field Entries | `pillars`, `provinces`, `projects`, `businesses`, `university_problems`, `field_entries`, `entry_metrics`, `photos` |
| D4 Pages, Stories & Consents | `page_versions`, `stories`, `consents`, `photo_consents` |
| D5 Audit Log | `audit_log` |

To change a diagram, edit it in FigJam, export it as PNG, and replace the file here with the same name.
