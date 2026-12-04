# SR&C documentation

Documentation for the Solomon Rise & Care Association (SRCA) website, staff tools and field app.
Written for the handoff from the INTEX team to SRCA.

**Source revision:** `main` · **Last reviewed:** 3 December 2026

## For graders

| Document | What it covers |
|---|---|
| [Where each requirement is](../README.md#for-graders-where-each-requirement-is) | INTEX brief, IS 401, 402, 403 and 404, each mapped to a file or page |
| [AI disclosure](ai-disclosure.md) | Which AI tools the team used, and what the team did itself |
| [IS 403 guide](is403.md) | Landing page, login, metric, cookies, external API and comments, with file locations |
| [IS 404 handoff](is404/README.md) | AWS architecture, evidence, roles, costs |

## Start here

| Document | Audience | What it covers |
|---|---|---|
| [Handoff and readiness](handoff.md) | SRCA leadership, incoming maintainer | What is ready, what is still open, ownership, sign-off criteria |
| [Admin guide](admin-guide.md) | SRCA staff | Day-to-day use: sign-in, CRM, field review, consent, page editing, users |
| [Runbook](runbook.md) | Whoever operates the system | Health checks, deploys, rollback, database restore, email, secrets |
| [Technical README](../README.md) | Developers | Local setup, folder map, deployment, configuration, test commands, and a table of every project deliverable |
| [IS 404 infrastructure handoff](is404/README.md) | Customer IT, graders | AWS architecture, traffic flow, health checks, database roles, costs, evidence, VPC CloudFormation |

## For developers

| Document | What it covers |
|---|---|
| [Developer guide](developer-guide.md) | Stack, request lifecycle, route map, common changes, debugging, gotchas |
| [Data dictionary](data-dictionary.md) | Every table, column, constraint, relationship and public view |
| [API reference](api-reference.md) | Field sync API, impact-map GeoJSON API and photo endpoints |

## Decisions and operations

| Document | What it covers |
|---|---|
| [Build vs. buy](build-vs-buy.md) | CRM, site management and email: build, configure or buy, with a recommendation |
| [Running costs](running-costs.md) | Every paid service, monthly estimate, budget position and account ownership |
| [Backups and restore](backups.md) | Automated backup configuration, recovery targets and the restore drill |
| [Email delivery](email-delivery.md) | Amazon SES, SPF/DKIM/DMARC, verification and troubleshooting |

## Security, privacy and inclusion

| Document | What it covers |
|---|---|
| [Threat model](threat-model.md) | Assets, STRIDE-style threats, controls and remaining risks |
| [Privacy](privacy.md) | Data inventory, consent, minimisation, cookies, third parties and rights |
| [Accessibility](accessibility.md) | WCAG 2.2 AA implementation evidence, gaps and test plan |
| [AI disclosure](ai-disclosure.md) | Which AI tools the team used to build the project, and what the team did itself |

## Architecture and data

| Document | What it covers |
|---|---|
| [Architecture diagrams](architecture/README.md) | System architecture, level-1 data flow and ERD |
| [Database schema](../db/schema.sql) | Tables, constraints, indexes and the public results views |
| [Normalisation workbook](database/intex_database.xlsx) | UNF → 3NF → surrogate keys |
| [Android field app](../android/README.md) | Build instructions, offline design and current scope |
| [DevOps tooling](../tools/devops/README.md) | Verification, packaging, preview and release scripts |

## Acceptance

| Document | What it covers |
|---|---|
| [Staff acceptance test](staff-acceptance-test.md) | The three tasks SRCA staff complete, without developer help, before sign-off |
