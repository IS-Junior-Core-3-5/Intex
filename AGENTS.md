# AI Agent Workflow — SRCA INTEX (Section 3, Group 5)

Instructions for any AI coding agent (Claude, Codex, Copilot, Cursor) working in this repo. Humans: read this too — it is our team process.

## The project in one paragraph
Website for Solomon Rise & Care Association (SRCA): a **public site** for donors and partners, an **admin site** for staff (login + MFA, Lite CRM, content publishing, consent records), and an **offline-first field app (PWA)** for staff in the Solomon Islands. Public results must be calculated from **approved field entries**, never typed text.

- Trello: https://trello.com/b/Mx27rQ4D/intex
- FigJam: https://www.figma.com/board/Yx5aFXlEKdau12bfBdq7nD
- Team: Jason Marks (PO), Brinley Gregory (SM), Andrew Gardner, Jack Mair

## Stack
- Node.js + Express 5, EJS views, express-session (cookies)
- PostgreSQL via Knex + pg (AWS RDS in production)
- Field app: PWA — service worker + IndexedDB, background sync
- Deploy: AWS Elastic Beanstalk (multi-AZ, ALB, HTTPS), DB creds from Secrets Manager via Beanstalk env properties

## Hard rules (never break these)
1. **No secrets in git.** DB credentials, API keys, session secrets come from `process.env`. Never commit `.env`.
2. **No direct pushes to `main`.** One branch per Trello card: `feature/<short-name>`. Merge through a pull request.
3. **Comment the code** to explain *why* (IS 403 requirement).
4. **Use parameterized SQL / Knex** — never string-concatenate user input into queries.
5. **Privacy:** never send beneficiary personal info or unconsented photos to any AI service. Every story/photo needs a consent record (guardian for children).
6. **Human in the loop:** AI features draft only. Nothing AI-generated is sent outside SRCA without staff approval.
7. **Low bandwidth:** any in-country page < 1 MB first load, readable in 5 s on slow 3G. Compress/resize images on upload. No video in-country.
8. **Accessibility:** WCAG 2.2 AA — alt text, 4.5:1 contrast, labels on every input, full keyboard use, 24px touch targets.
9. **Public numbers come from approved data** and always show an "as of" date.

## The workflow (one loop per Trello card)

| Step | Who | What the agent does | Skills / tools |
|---|---|---|---|
| 1. Pick | Human | Clock in on the Trello card. Paste the card + acceptance criteria to the agent. | Trello |
| 2. Plan | Agent | Restate the requirement, list files to touch, flag questions. Check MoSCoW + Definition of Done. | engineering:system-design |
| 3. Design (UI cards) | Agent | Choose the page pattern, then build with the design rules below. | setup-ui-ux-skills (once), frontend-design, page-patterns, typography, colour-palette, spacing |
| 4. Build | Agent | Create `feature/<name>` branch, small commits with clear messages. | GitHub MCP / git |
| 5. Self-review | Agent | Security, performance, a11y and "looks AI-generated" pass. | engineering:code-review, anti-slop, ux-audit, design:accessibility-review |
| 6. Test | Human + agent | Run locally (`npm start`), Lighthouse (a11y ≥ 90), throttled Slow 3G, keyboard-only. Field app: airplane-mode test. | engineering:testing-strategy |
| 7. PR | Agent | Open PR to `main` with what/why/how-tested. | GitHub MCP |
| 8. Merge | Human | A teammate reviews and merges. Move card to Done. | GitHub, Trello |
| 9. Log | Human | Add a line to `docs/AI-USE-LOG.md` (feeds the AI disclosure). | — |

## Design rules (so it doesn't look AI-generated)
- No glassmorphism, gradient/rainbow buttons, emoji icons, or stock "SaaS hero" layouts.
- One brand palette (from our logo/brand work), used 60-30-10. Two fonts max, free web fonts.
- Real photos with consent (compressed) over illustrations. Real SRCA numbers over filler.
- Buttons start with a verb ("Send inquiry", "Approve entry") — never "Submit" / "OK".
- Mobile first at 375px, then scale to desktop.

## Folder layout (target)
```
index.js            # Express app entry
routes/             # public.js, admin.js, field.js, api.js
views/              # EJS: public/, admin/, field/, partials/
public/             # css, js, images, manifest.json, service-worker.js
db/                 # create.sql, seed.sql, knexfile.js
docs/               # AI-USE-LOG.md, threat-model.md, admin-guide.md, runbook.md
```

## Definition of Done
Responsive (375–1280px) · works end-to-end · Lighthouse accessibility ≥ 90 · README requirement status updated · merged to `main` via PR · live on the custom domain.

## Class deliverables checklist (agents: keep these in mind)
- **IS 401:** daily FigJam PNGs, Trello burndown + time tracking.
- **IS 402:** 3NF normalization workbook, ERD, `db/create.sql` that creates + populates PostgreSQL.
- **IS 403:** landing page, login protecting staff features, ≥1 metric for logged-in users, cookies, ≥1 external API, commented code.
- **IS 404:** Beanstalk multi-AZ, custom DNS, HTTPS + redirect, RDS, Secrets Manager, merged PR link, handoff PDF.
- **All:** AI disclosure statement (built from `docs/AI-USE-LOG.md`).
