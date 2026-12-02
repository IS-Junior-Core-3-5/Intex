# Build vs. buy: CRM, site management and email

SR&C asked us to compare building, configuring an existing tool, and buying one for three parts of the system. This page explains what we chose for each and why.

**Who decides:** SR&C has about 115 employees, a few US staff who manage donors and content, and field staff on low-cost Android phones with slow, costly data. There is no in-house developer. So the deciding factors are monthly cost, how easy it is to keep running without a developer, and how well it fits SR&C's own workflow (field data → staff review → public results).

## Summary

| Area | Recommendation | Monthly cost | Main reason |
|---|---|---|---|
| CRM (inquiries, donors, partners) | **Build** (Lite CRM in the staff site) | $0 extra | It's built into the same database as field results and the site, and it's small enough to maintain |
| Site management (pages, results, stories) | **Build** (edit mode + drafts + publish) | $0 extra | Public results must come from approved field data, not typed text; no CMS does that out of the box |
| Email (auto-replies, notifications, sign-in codes) | **Configure** Amazon SES | About $0.10 per 1,000 emails | Sending email reliably is a solved problem; building a mail server is risky and SES is nearly free |

## CRM

| Option | Example | Cost (about) | Maintainability | Fit |
|---|---|---|---|---|
| Build | Our Lite CRM | $0 extra (runs on the existing server and database) | Small codebase (Express + Knex); documented in the README and runbook | Exactly SR&C's statuses (New → Contacted → In conversation → Partner/Donor → Closed), owners, notes, 5-business-day flag, AI triage with staff approval, admin-only CSV export logged in the audit log |
| Configure | HubSpot Free, Zoho CRM Free | $0 to start; paid tiers $15–$50+ per user per month | Vendor maintains it, but staff must learn a large tool | Inquiry form and field data live in a different system; custom statuses, audit of exports and AI rules need paid tiers or integration work |
| Buy | Salesforce Nonprofit (Power of Us: 10 free licenses), Bloomerang, Little Green Light | $0 for 10 Salesforce licenses (then paid); Bloomerang/LGL about $45–$125+ per month | Needs a trained admin to configure and keep it working | Strong for fundraising, but more than SR&C needs today and separate from the site and field data |

**Recommendation: build.** SR&C's CRM needs are small (one inquiry form, a handful of staff, five statuses). Keeping it in the same app means one login (with two-step sign-in), one audit log, one backup and no per-user fees. **When to switch:** if SR&C starts running large donation campaigns or needs donor receipts and gift tracking, export the CRM to CSV and move to Salesforce Nonprofit (free for 10 users) or Little Green Light.

## Site management

| Option | Example | Cost (about) | Maintainability | Fit |
|---|---|---|---|---|
| Build | Edit mode on the public site + drafts + publish + version history | $0 extra | Lives with the code; editors edit text in place and publish | Headline results are calculated from approved field entries, each with an as-of date; pages stay under 1 MB for slow 3G |
| Configure | WordPress, Strapi or another CMS | Hosting $10–$30/month, plus plugins | Plugin and security updates every month; a common target for attacks | Would need custom code to pull approved field data and keep pages light |
| Buy | Squarespace, Wix | $16–$30/month | Easy for staff | Can't calculate results from field data; heavier pages on slow connections; content locked in the vendor |

**Recommendation: build.** The main requirement ("results shown on the public site come from data staff record, not text typed into a page") rules out an off-the-shelf site builder. Our editor gives staff drafts, publish and version history without a developer, and it keeps pages light for the Solomon Islands.

## Email

| Option | Example | Cost (about) | Maintainability | Fit |
|---|---|---|---|---|
| Build | Run our own mail server | Server time plus constant upkeep | Hard: deliverability, blocklists, security patches | Poor: new servers are often marked as spam |
| Configure | **Amazon SES** (SMTP) | About $0.10 per 1,000 emails; the free tier covers low volume from AWS | AWS runs it; we only keep DNS records (SPF, DKIM, DMARC) correct | Sends from SR&C's own domain, in the same AWS account as the site |
| Buy | SendGrid, Mailgun, Postmark | Free tiers, then $15–$20+/month | Vendor runs it | Works, but adds another account and bill outside AWS |

**Recommendation: configure Amazon SES.** It's the cheapest reliable option and sits in the AWS account SR&C already owns. The app sends through standard SMTP (nodemailer), so switching to SendGrid or Postmark later only means changing `SMTP_HOST`, `SMTP_USER` and `SMTP_PASS`. Text-message sign-in codes use **Twilio** (pay per message) for the same reason: no phone hardware to run, and it's optional (staff can use email codes).

Setup steps, DNS records and delivery testing: [email-delivery.md](email-delivery.md). Every paid service and the monthly estimate: [running-costs.md](running-costs.md).

## Trade-offs we accept

- A built CRM and editor means SR&C depends on this codebase. We reduced that risk with plain technology (Node.js, PostgreSQL, Knex), a README, an admin guide and a runbook.
- SES starts in "sandbox" mode and only sends to verified addresses until AWS approves production access. Request it before launch.
