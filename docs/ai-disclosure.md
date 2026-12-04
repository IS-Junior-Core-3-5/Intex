# AI disclosure

The INTEX brief encourages AI tools and asks each team to say what AI was used for and what the team did
itself. This statement covers **how we built the project**. How the running website uses AI (Amazon
Bedrock for inquiry triage, reply drafts and donor updates) is described in the README's
[AI features](../README.md#ai-features) section and in the [privacy policy](https://solomonrise.3-05.is404.net/privacy).

> **Team review needed before submission.** This draft was written from the repository history
> (commit authors, `Co-authored-by` trailers and branch names). Each team member should confirm or correct
> their own row.

## Tools used

| Team member | Tools (from the repository history) | Used for |
|---|---|---|
| Jason Marks (Product Owner) | Claude (Anthropic), credited as co-author on 81 commits | Drafting and reviewing code for staff accounts, two-step sign-in, account approval and forgot password; deployment checks; documentation (handoff, runbook, threat model, backups, IS 404 handoff); the ERD image; the RDS restore drill |
| Jack Mair | OpenAI Codex (`codex/` branches) | AI features (Bedrock triage, reply drafts, donor updates), email branding, public navigation, DevOps scripts and the evaluation fixtures (see the README's development disclosure) |
| Brinley Gregory (Scrum Master) | GitHub Copilot, credited as co-author on 9 commits; OpenAI Codex | Admin edit mode and image editing; publishing and displaying image changes; image upload handling; staff sign-in navigation; replacing the Water and Shelter placeholder photo; code comments |
| Andrew Gardner | OpenCode, Jan AI | | Andrew Gardner | Opencode, Jan AI | Jan helped with drafting PRDs and build prompts, Opencode assisted with development in the android app and site 'Note: Neither AI tool appears in the repository history as they just commit under Andrews account' | |

## What the team did itself

- **Problem and design work.** Personas, journey maps, the problem/solution matrix, MoSCoW priorities, wireframes and the final design were done by the team in FigJam, with Scrum sprints tracked in Trello.
- **Decisions.** The team chose the architecture (one Node.js app on Elastic Beanstalk with RDS PostgreSQL), which client requirements to change and why, the database design, and every scope cut and addition.
- **Review and testing.** AI-assisted changes should be reviewed and tested by the team before submission. Some Codex changes in this work session were pushed directly to `main`; GitHub reported that the pushes bypassed its pull request requirement and the required `Node 24 checks and startup` status check. Automated tests were not run for those changes. The automated suite (`npm test`) covers the public pages, forms, consent, sign-in with the email code, forgot password, the field sync API and AI features. The team ran the airplane-mode field test, the 40-inquiry AI accuracy evaluation and the restore drill, and checked the live site.
- **Ownership.** The team is responsible for all submitted work and can explain how each part works.

## Safeguards

- No real beneficiary data, passwords or secrets were given to AI coding tools; test data in the repository is fictional.
- AI-generated changes should receive the same review as hand-written code. As noted above, some Codex changes in this work session were pushed directly to `main` without the required pull request or status check.
