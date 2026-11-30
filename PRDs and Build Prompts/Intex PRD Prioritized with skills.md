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

> _Why first?_ Immediate visibility builds trust with audiences and stakeholders.

### 🔝 2. Inquiry Form with Consent Logic

_Enables responsible user engagement_

- Form captures contact details + explicit opt-in for story/photo sharing
- Users must affirm consent before submission
- Data stored locally until reviewed by staff (with audit trail)

> _Why second?_ Directly addresses privacy compliance and builds trust early.

### 🔝 3. Secure Staff Login with MFA & Role-Based Access

_Protects user accounts and system integrity_

- Multi-Factor Authentication enforced at login
- Roles defined: Admin, Editor, Viewer
- Permissions scoped per role (e.g., no editing for viewers)

> _Why third?_ Required before any internal feature can operate safely.

### 🔝 4. Lite CRM Module

_Operational backbone for team coordination_

Includes:

- Owner assignment per record
- Status tracking (Draft → Review → Published)
- Notes logging with timestamps
- CSV export functionality for reporting
- Auto-reply rules based on inquiry type

> _Why fourth?_ Enables workflow automation; critical once staff can log in securely.

### 🔝 5. Offline Field App That Syncs When Online ("Airplane Mode Test")

_Mission-critical tool for field teams_

- Runs fully offline with local database
- All edits persist until internet connection resumes
- Automatically syncs when back online (no data loss)
- Designed to pass the "airplane mode test" rigorously

> _Why fifth?_ Most complex technical component but essential for mission delivery in remote settings.

---

## Non-functional Requirements

### ✅ Data Privacy Compliance

- Full compliance with GDPR and CCPA standards
- All user data encrypted at rest (AES-256)
- Consent logs stored as immutable audit trail

### ✅ High Availability SLA

- Target: 99.9% uptime across the entire platform
- Downtime monitored proactively via monitoring dashboards

---

## Success Metrics

Export

|KPI|Target|
|---|---|
|Inquiry Response Time Reduction|≥80% improvement vs baseline|
|Field Data Completeness Rate|>75% post-deployment|

> _Note: These are outcome-based metrics, not engineering requirements. They will be measured after MVP launch._

---

## ✅ AI BUILD PROMPT INSTRUCTIONS (VectorLab UX Skills Enforcement)

Mandatory Execution Order:  
All features must be built using this skill chain:

1. `vectorlab-ux-skills:setup-ui-ux-skills:` → Run first. This sets the _foundation_​:
    
    - Define your visual identity, banned patterns, accessibility baseline (WCAG 2.2 AA), and tone of voice.
    - Explicitly reject glassmorphism, rainbow gradients, cartoon empty states — no corporate fluff allowed.
2. `vectorlab-ux-skills:anti-slop:` → Apply immediately after setup:
    
    - Eliminate any "AI-generated" aesthetics (glass effects, animated borders, excessive motion).
    - Ensure every component feels _intentional_​, not templated or noisy.
3. Visual System Enforcement (`vectorlab-ux-skills:*`):
    
    - Typography: Use a consistent type scale with clear hierarchy (e.g., H1/H2/H3). Prefer system fonts where possible.
    - Colour Palette: Enforce 60/30/10 split (background, accent, text) — never use more than one gradient unless justified by content.
    - Spacing: Strictly follow a 4/8-pt rhythm for padding/margin; align components horizontally and vertically using grid logic.
    - Page Patterns: Assign fixed layouts per page type:
        - _List_ → Cards with clear headers, action verbs
        - _Detail_ → Clean card layout with collapsible sections
        - _Form_ → Horizontal field groups, inline labels, error states
        - _Dashboard_ → Minimal metrics grid with consistent spacing between cards
        - _Landing Page_ → Hero + CTA stack without distracting animations
4. Forms & Copy (`vectorlab-ux-skills:forms`, `design:ux-copy`):
    
    - Labels must be descriptive and actionable.
    - Buttons should use strong verbs (“Submit”, “Accept”, “Update”) — no passive or generic phrasing.
    - Empty states should be minimal, text-only, and explain the user’s action clearly (e.g., "No stories yet? Start by sharing your experience").
    - Errors must appear inline with specific fixes.
5. Mobile & Accessibility (`vectorlab-ux-skills:viewports`, `design:accessibility-review`):
    
    - Design for viewports between 375px and 1280px — ensure mobile-first breakpoints are respected.
    - Support keyboard navigation, screen readers (ARIA tags), and reduced motion modes without degradation in usability.
6. Motion & Loading (`vectorlab-ux-skills:loaders`, `vectorlab-ux-skills:motion`):
    
    - Any transitions must be lightweight — avoid heavy animations on 3G connections.
    - Use simple loaders (e.g., spinner or dot animation), not micro-interactions unless performance-critical.
7. Final Quality Gates (`vectorlab-ux-skills:ux-audit`, `design:design-critique`):
    
    - Before shipping any page, run an UX audit against every VectorLab skill listed above.
    - Perform a design critique to evaluate consistency across components and overall user experience quality.

> 🔑 Critical Rule​: If the agent generates any UI that violates anti-slop rules or lacks visual coherence, stop generation immediately. Rebuild with the correct foundation enforced first.

---

## Final Notes

This prioritization ensures:

- User value is delivered first (public site → inquiry form)
- Security underpins all features (login → CRM → field app)
- Technical complexity is managed sequentially — avoiding over-engineering early cycles

✅ This document can now be used for sprint planning, stakeholder alignment, and technical architecture decisions.

---

## 🚀 AI Agent Execution Directive Summary

> Build everything here only if the following are met:
> 
> 1. `setup-ui-ux-skills` ran first → Visual identity is locked in
> 2. No glassmorphism or rainbow gradients exist anywhere
> 3. All forms have clear labels, errors, and verbs
> 4. Accessibility rules (WCAG AA + mobile) are baked into every component
> 5. Motion is light — zero micro-interactions unless essential
> 6. Final page passes `ux-audit` → No skipped skills

Failure to follow this chain results in rejection of output.