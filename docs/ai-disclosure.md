# AI disclosure

The INTEX brief encourages AI tools and asks each team to say what AI was used for and what the team did
itself. This statement covers **how we built the project**. How the running website uses AI (Amazon
Bedrock for inquiry triage, reply drafts and donor updates) is described in the README's
[AI features](../README.md#ai-features) section and in the [privacy policy](https://solomonrise.3-05.is404.net/privacy).

## Tools used

| Team member | Tools | Used for |
|---|---|---|
| Jason Marks (Product Owner) | Claude (Anthropic) | Drafting and reviewing code for staff accounts, two-step sign-in, account approval and forgot password; the Admin, Board and Field staff roles; admin delete tools, contact editing and stories in Content records; the shared grader login and the 90-day sign-in; the Overview metrics page for admins; partner tiles on the About page; deployment and AWS checks, including the RDS restore drill; documentation (README and grader map, IS 403 guide, handoff, runbook, threat model, backups, privacy policy, IS 404 handoff); the ERD image; filling in the FigJam board |
| Jack Mair | OpenAI Codex (`codex/` branches) | AI features (Bedrock triage, reply drafts, donor updates), email branding, public navigation, DevOps scripts and the evaluation fixtures (see the README's development disclosure) |
| Brinley Gregory (Scrum Master) | GitHub Copilot, credited as co-author on 9 commits; OpenAI Codex | Admin edit mode and image editing; publishing and displaying image changes; image upload handling; staff sign-in navigation; replacing the Water and Shelter placeholder photo; code comments |
| Andrew Gardner | OpenCode, Jan AI | Jan helped draft the PRDs and build prompts; OpenCode assisted with development of the Android app and the website. Neither tool appears in the repository history because the work was committed under Andrew's account |

## What the team did itself

- **Problem and design work.** Personas, journey maps, the problem/solution matrix, MoSCoW priorities, wireframes and the final design were done by the team in FigJam, with Scrum sprints tracked in Trello.
- **Decisions.** The team chose the architecture (one Node.js app on Elastic Beanstalk with RDS PostgreSQL), which client requirements to change and why, the database design, and every scope cut and addition.
- **Review and testing.** Team members read and ran AI-assisted changes before keeping them. Most changes were merged through GitHub pull requests that had to pass the `Node 24 checks and startup` check. Some smaller changes were committed directly to `main` without a pull request; the full automated test suite was run afterward on the final submitted code and passes. The automated suite (`npm test`) covers the public pages, forms, consent, sign-in with the email code, forgot password, the 90-day sign-in, the grader login, roles, deletes, the field sync API and the AI features. The team ran the airplane-mode field test, the 40-inquiry AI accuracy evaluation and the restore drill, and checked the live site.
- **Ownership.** The team is responsible for all submitted work and can explain how each part works.

## Safeguards

- No real beneficiary data, passwords or secrets were given to AI coding tools; test data in the repository is fictional.
- AI-generated code went through the same review and the same automated tests as hand-written code.
