# INTEX PRD – Prioritized Edition (AI Build Prompt Enhanced)

> _Version 1.2 | Generated November 30, 2026_

## Vision

To empower SRCA staff with a secure, accessible, and self-sufficient digital platform that ensures transparency, user consent, and operational resilience — especially in remote or offline field environments.

---

## Scope

This document defines the technical requirements for launching the INTEX platform. It includes core features required to support public outreach and internal operations while maintaining strict data ownership, privacy standards, and system reliability.

---

## Core Features (Prioritized)

### 🔝 1. Public Website Pages

_Foundation of brand presence and transparency_

- Home page: Welcome message + key initiatives
- About page: Mission statement & team info
- Our Work page: Case studies / projects
- Impact Map: Visual representation of social outcomes
- Businesses section: Organizational structure
- Accountability page: Governance model
- Contact page: Direct reach for inquiries
- Privacy Notice page: Data practices, retention, withdrawal, and deletion contact (linked from the form and footer)
- Terms of Use page: Acceptable use, intellectual property, disclaimers
- Accessibility Statement (recommended): Conformance target, known limitations, and accommodation contact

> _Why first?_ Immediate visibility builds trust with audiences and stakeholders.

### 🔝 2. Inquiry Form with Consent Logic

_Enables responsible user engagement_

- Form captures contact details, inquiry type, and explicit opt-in for story/photo sharing
- Users must affirm consent before submission; consent is separate per purpose and withdrawable
- Data stored in the application database until reviewed by staff; every staff action is recorded in the audit log

**Inquiry types (required, single-select):**

| Type | Default owner | First response | Auto-reply |
|---|---|---|---|
| Request services or support | Intake coordinator | 1 business day | Next steps + emergency notice |
| Share my story | Communications | 3 business days | Thanks + release link |
| Volunteer | Volunteer coordinator | 2 business days | Application link |
| Donate or partner | Development | 3 business days | Thank-you + contact info |
| Media or press | Communications | 1 business day | Received + press contact |
| General question | Admin | 2 business days | Received + reference number |
| Other | Triage | 2 business days | Received + reference number |

- Store each type as a stable code, not only its display label; validate the list with SRCA before launch.
- "Other" requires a short description (200 characters).
- Capture preferred contact method (email, phone, or text) separately from consent.
- Consent wording and document links follow the Privacy, Legal, and Accessibility Documents section.

**Age and guardian check (required for story/photo submissions):**

- The form asks whether the story/photo is about the submitter or someone else, and whether that person is under 18.
- If the person is under 18, the form requires a guardian name, guardian email, and a guardian consent checkbox before story/photo consent can be accepted.
- A submission without guardian consent is stored with `release_status = Missing` until a guardian-signed release is on file.

> _Why second?_ Directly addresses privacy compliance and builds trust early.

### 🔝 3. Secure Staff Login with MFA & Role-Based Access

_Protects user accounts and system integrity_

- Multi-Factor Authentication enforced at login
- Roles defined: Admin and Editor
- Permissions scoped per role (editors cannot manage staff accounts)
- Sign-in, failed sign-in, role changes, and permission changes are recorded in the audit log

> _Why third?_ Required before any internal feature can operate safely.

### 🔝 4. Lite CRM Module

_Operational backbone for team coordination_

Includes:

- Owner assignment per record
- Status tracking (Draft → Review → Published)
- Notes logging with timestamps
- CSV export functionality for reporting
- Auto-reply rules based on inquiry type (see the inquiry types table in §2), including default owner and first-response target
- Release status per record: `Missing` → `Pending` → `Signed` → `Withdrawn`; the publish action is blocked unless the status is `Signed`
- Per-record history of staff changes and exports (see Security and Audit Logging)

> _Why fourth?_ Enables workflow automation; critical once staff can log in securely.

### 🔝 5. Offline Field App That Syncs When Online ("Airplane Mode Test")

_Mission-critical tool for field teams_

- **Local-first writes:** every create/edit/delete is written to an encrypted local database and a durable outbox before the UI confirms success.
- **Client-generated IDs:** use UUIDs so records can be created offline; repeated uploads of the same ID are idempotent.
- **Sync protocol:** push the outbox in order → pull server changes since the last cursor → apply in a transaction. Store the cursor locally.
- **Conflict policy:** different fields edited on different devices use field-level last-write-wins by server receipt time. The same record edited on two devices keeps both versions, marks `Conflict`, and requires staff resolution — never a silent overwrite. Deletes are tombstones; a delete beats an older edit, and an explicit newer restore beats a delete.
- **Status:** each record shows `Pending`, `Syncing`, `Synced`, `Conflict`, or `Failed`.
- **Retry:** exponential backoff with jitter; failed items stay queued and can be retried manually; no duplicate records.
- **Limits:** support at least 7 days offline and a defined record count; warn at 80% storage and fail gracefully at the limit.
- **Security:** encrypted local database, device-bound session, remote wipe on logout/revocation, and no PII in logs.
- **Time:** server time is authoritative; client timestamps are metadata only.
- **Acceptance:** the airplane-mode test plus a two-device conflict test and a forced-kill test.

> _Why fifth?_ Most complex technical component but essential for mission delivery in remote settings.

---

## Acceptance Criteria (MVP)

Each criterion is testable by someone who did not write the code. IDs are referenced by tests and Trello cards.

### 1. Public Website Pages

- **AC-1.1** Given any public page, when it loads, then it returns `200` and has a unique `<title>` and meta description.
- **AC-1.2** Given the header/footer navigation, when I navigate by keyboard only, then every page is reachable, focus is visible, and no link is a dead end.
- **AC-1.3** Given widths 320/375/768/1024/1440/1920, when I view each page, then there is no horizontal scroll and no overlapping text.
- **AC-1.4** Given the site, when I run axe or Lighthouse, then there are zero critical/serious accessibility issues and body-text contrast is at least 4.5:1.
- **AC-1.5** Given the footer, when I open it, then the Privacy Notice and Terms of Use are linked.

### 2. Inquiry Form with Consent Logic

- **AC-2.1** Given missing required fields, when I submit, then each field shows an inline error with a specific fix and no record is created.
- **AC-2.2** Given the consent checkboxes are unchecked by default, when I try to submit, then submission is blocked and the copy explains what each consent covers.
- **AC-2.3** Given valid input and consent, when I submit, then exactly one inquiry is stored with type, contact details, consent purpose, timestamp, and policy version, and I see a confirmation with a reference number.
- **AC-2.4** Given a second identical submission within 60 seconds, when I submit, then it is rejected or rate-limited with a clear message.
- **AC-2.5** Given I withdraw consent, when staff view the record, then the withdrawal is logged and `release_status` is set to `Withdrawn`.
- **AC-2.6** Given an invalid email or phone number, when I submit, then the error is inline and specific.
- **AC-2.7** Given an inquiry type, when it is submitted, then the type is stored as a stable code and routed to the default owner in the inquiry types table.
- **AC-2.8** Given a story/photo submission about someone under 18, when I submit, then guardian name, guardian email, and guardian consent are required, and `release_status` remains `Missing` until a guardian-signed release is on file.

### 3. Secure Staff Login with MFA & Role-Based Access

- **AC-3.1** Given I am not signed in, when I request `/admin` or an admin API, then I am redirected to login (HTML) or receive `401` (API).
- **AC-3.2** Given correct credentials but a missing or wrong TOTP code, when I sign in, then no session is created and the error does not reveal which factor failed.
- **AC-3.3** Given five failed attempts, when I try again, then the account is locked for 15 minutes or backed off.
- **AC-3.4** Given an unsupported role, when it attempts a protected action, then the server returns `403`; an Editor cannot manage users; an Admin can.
- **AC-3.5** Given 30 minutes of inactivity, when I make a request, then the session has expired; logout invalidates the session server-side.
- **AC-3.6** Given a recovery code, when I use it, then it works once and is invalidated.

### 4. Lite CRM Module

- **AC-4.1** Given a staff user, when I create/edit/assign an owner/change status/add a note, then the change persists with author and UTC timestamp.
- **AC-4.2** Given the status graph, when I attempt an invalid transition (for example Published → Review as an Editor), then it is rejected.
- **AC-4.3** Given a filtered list, when I export CSV, then it contains exactly the visible rows and columns, the export is logged, and cells beginning with `=`, `+`, `-`, or `@` are escaped.
- **AC-4.4** Given an inquiry of type X, when it is submitted, then exactly one auto-reply for type X is sent within 60 seconds, and retries do not duplicate it.
- **AC-4.5** Given a story or photo whose `release_status` is not `Signed`, when staff try to publish, then the action is blocked and the missing release is identified.
- **AC-4.6** Given staff create, update, delete, publish/unpublish, change consent, or export data, then an append-only audit entry records the actor, UTC time, action, record or export filters, and the entry cannot be edited or deleted by staff.
- **AC-4.7** Given a story/photo record, when staff attempt a `release_status` transition, then only the allowed transitions succeed; invalid transitions return `409`, and withdrawal unpublishes live content.

### 5. Offline Field App That Syncs When Online

- **AC-5.1** Given airplane mode, when I create or edit 20 records and force-quit/reopen the app, then all 20 are present with status `Pending`.
- **AC-5.2** Given pending records, when connectivity returns, then all sync within 60 seconds, server counts match, and retrying the same payload creates no duplicates.
- **AC-5.3** Given the same record edited on two devices offline, when both sync, then the conflict is surfaced in the UI and both versions are retained — no silent overwrite.
- **AC-5.4** Given an offline delete, when sync completes, then a tombstone is stored and a stale device cannot resurrect the record.
- **AC-5.5** Given local data, when the device is inspected, then the local database is encrypted; after logout or remote wipe, the data is unreadable.
- **AC-5.6** Given a failed sync, when I retry, then the item stays queued, shows an error, and succeeds once without duplicating.

### Non-functional Acceptance Criteria

- **AC-N1** Given the latest backup, when restored into a clean environment, then it completes within RTO and row counts match.
- **AC-N2** Given the external uptime monitor, when the month ends, then availability is calculated and reported against the target.
- **AC-N3** Given a mid-tier mobile connection, when the landing page loads, then LCP is ≤2.5s at p75.
- **AC-N4** Given a subject ID, when staff retrieve consent history, then every grant and withdrawal with policy version is visible.
- **AC-N5** Given only essential cookies are enabled, when I inspect the browser storage, then no analytics or marketing cookies are present.
- **AC-N6** Given an HTTP request, when it reaches the application, then it redirects to HTTPS and returns an HSTS header.
- **AC-N7** Given the threat model, when it is reviewed before launch, then it lists assets, actors, trust boundaries, top threats, and mitigations.

---

## Non-functional Requirements

### ✅ Data Privacy Compliance

- Design to GDPR/CCPA-aligned practices: data minimization, purpose limitation, granular opt-in consent, access/correction/erasure handling, and defined retention limits.
- Capture consent separately per purpose (contact reply, story publication, photo use), recorded with a timestamp and the policy version shown at submission; make consent withdrawable at any time.
- Host data in the US (`us-east-1`). Any EU/EEA personal data requires an approved transfer mechanism and legal review before launch.
- Encrypt data at rest (AES-256) and in transit (TLS 1.2+); manage keys with rotation.
- Obtain legal review before describing the platform as "GDPR compliant" or "CCPA compliant," and confirm applicable jurisdictions with the client.
- Consent events are recorded with timestamp, purpose, and policy version; consent history is retained as described in the Privacy Notice.

### ✅ Security and Audit Logging

- Enforce HTTPS for all traffic (TLS 1.2+, HTTP → HTTPS redirect, HSTS). No personal data over HTTP.
- Enforce role-based access and MFA for all staff accounts; check permissions server-side (see feature 3).
- Maintain an append-only audit log for staff actions: create, update, delete, publish/unpublish, consent changes, and CSV exports. Each entry records the actor, UTC timestamp, record ID, action, changed fields (or before/after values), IP address, and user agent. Staff cannot edit or delete audit entries.
- Export audit entries include the filters used, row count, and fields exported.
- Keep a short threat model (`docs/threat-model.md`) covering assets, actors, trust boundaries, top threats, and mitigations. Review it before launch.
- Audit logs must not contain secrets or unnecessary personal data; redact sensitive values.

### ✅ Availability Target and Recovery Objectives

- MVP target: 99.5% monthly availability for the public landing page, excluding announced maintenance and events outside the team's control (99.5% ≈ 3h 39m per month).
- Measurement: external uptime check every 5 minutes; monthly availability = successful checks ÷ total checks.
- Recovery: RTO 4 hours and RPO 24 hours for MVP; revisit after the database and backups are live.
- This is an internal service objective, not a contractual SLA with financial remedies.
- A 99.9% final-platform target requires multi-AZ application instances, a managed multi-AZ database, health checks, and on-call response. Adopt it only when that architecture exists.

---

## Privacy, Legal, and Accessibility Documents

### Privacy Notice (required for MVP)

Linked from the inquiry form and the site footer. It must cover:

- what personal data is collected and why
- who can see it and where it is stored (US)
- how long it is kept
- how to access, correct, withdraw consent, or request deletion
- who to contact with privacy questions
- the policy version and effective date

### Terms of Use (required before public launch)

Covers acceptable use, intellectual property, user-submitted content, disclaimers, limitation of liability, and governing law. Link it in the footer. Legal review is recommended.

### Photo and Story Release (required before publication)

A signed release is required before publishing any identifiable story or photo. It covers:

- what is being published and where
- the scope and duration of permission
- how to withdraw permission and request takedown
- guardian signature and contact for anyone under 18
- a `release_status` field in the CRM (`Missing` → `Pending` → `Signed` → `Withdrawn`) that must be `Signed` before publication

#### Build instructions: release status and publish gate

Implement this as a server-enforced state machine on every story/photo record. Do not rely on hiding the Publish button.

**Data model**

- Add `release_status` with values `missing`, `pending`, `signed`, and `withdrawn`. Default to `missing` and enforce the allowed values with a database enum or check constraint.
- Add `release_signed_at` (UTC timestamp), `release_reference` (form ID or private document path), and `release_recorded_by` (staff user ID).
- If the subject is under 18, store `guardian_name`, `guardian_email`, and `guardian_consent_at`. A guardian-signed release is required before status can become `signed`.
- Store release documents in private storage, not a public bucket. Use short-lived signed URLs and audit access.
- Add `published_at` and `unpublished_at`. If the database supports it, add a check constraint so a record cannot be published unless `release_status = 'signed'`.
- Backfill existing records to `missing`; nothing is publishable until reviewed.

**Allowed transitions**

- `missing` → `pending` (release sent) or `withdrawn`
- `pending` → `signed` (signed release received), `missing` (request cancelled), or `withdrawn`
- `signed` → `withdrawn` (consent withdrawn)
- `withdrawn` → `pending` (new release requested)
- Reject every other transition with `409 Conflict` and a message naming the current status.

**Enforcement**

- Add a single service function such as `canPublish(record)` and call it from every publish path.
- The publish endpoint requires an authenticated Editor or Admin, checks `release_status === 'signed'`, and returns `409` with the current status if not.
- Enforce in the service/database layer, not only in EJS templates or client-side JavaScript.
- On `withdrawn`, unpublish any live content immediately and block re-publish until a new signed release exists.
- Do not expose status changes on public routes.

**UI**

- Show a status badge and the next action on each CRM record.
- Disable or hide Publish with a reason when the status is not `Signed`.
- Add a "Record signed release" action that requires the signed date and a reference; it sets the status to `Signed`.
- Add a "Withdraw consent" action that requires a reason; it sets the status to `Withdrawn` and unpublishes the content.
- Show guardian fields when the subject is under 18.
- Show the status history (who changed it, when, and why) on the record.

**Audit**

- Every status change, publish, unpublish, and release-document access writes an append-only audit entry with actor, UTC time, old → new status, reference, and reason.
- Never log the release document contents or guardian contact details in the audit message.

**Tests**

- Unit: every allowed transition succeeds; every disallowed transition returns `409`.
- Integration: publish is rejected for `missing`, `pending`, and `withdrawn`; allowed for `signed`; withdrawal unpublishes live content.
- Integration: an unsupported role cannot change status or publish; an Editor/Admin can.
- E2E: submit → `pending` → record signed release → publish → withdraw → unpublished and blocked from re-publish.
- Under-18 path: a record cannot reach `signed` without guardian fields and guardian consent.

### Cookies (MVP: essential only)

Use only essential cookies required to operate the site (session and CSRF). Do not add analytics, advertising, or third-party tracking cookies. If tracking is added later, update the Privacy Notice and add a consent mechanism before enabling it. No cookie banner is required while only essential cookies are used.

### Accessibility Statement (recommended)

A short public page stating the conformance target (WCAG 2.2 AA), known limitations, the date of the last review, and a contact for accommodation requests. It is not a substitute for building accessible pages, but it tells users what to expect and how to report a barrier.

---

## Success Metrics

|KPI|Definition|Baseline|Target|Source|
|---|---|---|---|---|
|First response time|Median hours from submission to first staff reply|Measure 2 weeks pre-launch, or audit the last 20 inquiries|≤24 business hours|CRM timestamps|
|Resolution time|Median days from submission to Closed|Same sample|≤5 business days|CRM status|
|Field data completeness|Required fields populated ÷ required fields per submitted record|N/A|≥90%|Field database|
|Sync success rate|Queued writes auto-synced within 15 minutes of reconnect ÷ all queued writes|N/A|≥99%|Sync logs|
|Consent coverage|Submissions with a versioned consent record ÷ all submissions|N/A|100%|Database|
|Form completion|Submitted ÷ started|N/A|≥60% (tune after 2 weeks)|Event tracking|
|Uptime|Successful checks ÷ total checks|N/A|Per availability target|External monitor|

> _Notes: Measure monthly and report against the target. If a metric cannot be instrumented, move it to the launch checklist instead of calling it a KPI. Define the query or dashboard for each number._

---

## ✅ AI Build Prompt Instructions (VectorLab UX Skills Enforcement)

### Prerequisite: verify skills before building

The requirements in this section are mandatory. The named skills are the preferred way to satisfy them. If a skill is unavailable, apply its written requirements manually and record the fallback in the build log. Never invent, guess, or substitute an unvetted skill.

Before starting, confirm each skill resolves, and log `skill ID → available/unavailable`:

| Step | Skill | Purpose |
|---|---|---|
| 1 | `vectorlab-ux-skills:setup-ui-ux-skills` | Visual identity, accessibility baseline, tone |
| 2 | `vectorlab-ux-skills:anti-slop` | Remove AI-generated visual patterns |
| 3 | `vectorlab-ux-skills:forms` | Form layout, labels, errors |
| 4 | `vectorlab-ux-skills:ux-copy` | Labels, button verbs, empty states |
| 5 | `vectorlab-ux-skills:viewports` | Responsive behavior |
| 6 | `vectorlab-ux-skills:accessibility-review` | Keyboard, screen reader, contrast |
| 7 | `vectorlab-ux-skills:loaders` | Loading states |
| 8 | `vectorlab-ux-skills:motion` | Transitions and reduced motion |
| 9 | `vectorlab-ux-skills:ux-audit` | Pre-ship audit |
| 10 | `vectorlab-ux-skills:design-critique` | Consistency critique |

> **Namespace note:** earlier drafts referenced `design:ux-copy`, `design:accessibility-review`, and `design:design-critique`. Confirm the installed IDs and update this table once; do not run the same step twice under two names.

### Mandatory execution order

1. **Foundation** — `vectorlab-ux-skills:setup-ui-ux-skills`
    - Lock in: type scale, palette (with hex values), 4/8 spacing scale, motion policy, tone of voice, and a banned-pattern list.
    - Accessibility baseline: WCAG 2.2 AA.
    - Explicitly ban glassmorphism, rainbow gradients, cartoon empty states, and corporate filler.
2. **Anti-slop** — `vectorlab-ux-skills:anti-slop`
    - Remove glass effects, animated borders, excessive motion, and other "AI-generated" aesthetics.
    - Every component must be intentional; no templated or noisy decoration.
3. **Visual system**
    - Typography: one consistent type scale with clear H1/H2/H3 hierarchy; system fonts preferred.
    - Color: 60/30/10 split (60% neutral background, 30% secondary surfaces, 10% accent). Text must use a contrast-compliant neutral, not the accent band. No gradients except a single subtle brand gradient that carries meaning.
    - Spacing: 4/8-pt rhythm for padding and margin; align components on a grid.
    - Page patterns:
        - _List_ → cards with clear headers and action verbs
        - _Detail_ → clean card with collapsible sections
        - _Form_ → grouped fields, visible labels, inline errors
        - _Dashboard_ → minimal metrics grid with consistent spacing
        - _Landing_ → hero + CTA stack without distracting animation
4. **Forms and copy** — `vectorlab-ux-skills:forms`, `vectorlab-ux-skills:ux-copy`
    - Labels are descriptive and actionable; placeholders never replace labels.
    - Buttons use strong verbs ("Send inquiry", "Accept", "Update"); never use "Submit" or "OK".
    - Empty states are minimal, text-only, and explain the next action.
    - Errors appear inline, next to the field, with a specific fix.
5. **Mobile and accessibility** — `vectorlab-ux-skills:viewports`, `vectorlab-ux-skills:accessibility-review`
    - Support 320px through 1920px (team DoD minimum: 375–1280px); test at 320, 375, 768, 1024, 1440, and 1920.
    - Keyboard navigation, visible focus, screen-reader labels, and reduced-motion support must all work.
6. **Motion and loading** — `vectorlab-ux-skills:loaders`, `vectorlab-ux-skills:motion`
    - Transitions must be lightweight and must not block interaction; budget for 3G.
    - Use simple spinners or dot loaders; avoid micro-interactions unless they serve a task.
7. **Final gates** — `vectorlab-ux-skills:ux-audit`, `vectorlab-ux-skills:design-critique`
    - Run the audit against every rule above before shipping any page.
    - Perform a design critique for consistency across components and pages.

### Ship checklist

- [ ] Every skill above resolved, or its fallback recorded in the build log
- [ ] Visual identity documented (type, color, spacing, motion, tone)
- [ ] No banned patterns: glassmorphism, rainbow/multi-stop gradients, animated borders, cartoon empty states
- [ ] Forms have visible labels, inline errors with fixes, and verb-first buttons
- [ ] WCAG 2.2 AA verified; keyboard, screen reader, focus, contrast, and reduced motion tested
- [ ] Responsive at 320/375/768/1024/1440/1920 with no horizontal scroll
- [ ] `ux-audit` and design critique complete; findings resolved or listed
- [ ] Build log records each skill run, its ID, and the result

> 🔑 **Critical rule:** If a banned pattern appears or a page fails a gate, remove the pattern, rebuild against the foundation above, and re-run this checklist before merging. Do not merge or deploy a page that fails a gate.

---

## Final Notes

This prioritization ensures:

- User value is delivered first (public site → inquiry form)
- Security underpins all features (login → CRM → field app)
- Technical complexity is managed sequentially — avoiding over-engineering early cycles

✅ This document can now be used for sprint planning, stakeholder alignment, and technical architecture decisions.

---

## 🚀 AI Agent Execution Directive Summary

> Build only when all of these are true:
>
> 1. `setup-ui-ux-skills` completed → visual identity and banned-pattern list are recorded.
> 2. No glassmorphism or rainbow/multi-stop gradients exist anywhere.
> 3. Every form has visible labels, inline errors with fixes, and verb-first buttons.
> 4. WCAG 2.2 AA is verified, and layouts hold from 320px to 1920px.
> 5. Motion is minimal and honors `prefers-reduced-motion`.
> 6. `ux-audit` and design critique pass, or every finding is documented with an owner.
>
> If a skill is missing, apply its written requirements manually and log the fallback. Missing tooling is not a reason to skip a requirement.
