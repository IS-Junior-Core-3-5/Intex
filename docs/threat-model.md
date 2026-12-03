# Threat model

A short look at what we protect, who might attack it, and what stops them. Format: STRIDE-style threats, each with the control we built and what's still open.

## What we protect

| Asset | Why it matters |
|---|---|
| Inquiry and contact records (CRM) | Names, emails, phone numbers and giving ranges of donors and partners |
| Field entries, photos and consent records | Photos and stories of community members, including children; consent must be provable |
| Public results | Donors trust these numbers; they must come only from approved entries |
| Staff accounts | Admins can export the CRM and change roles |
| Database credentials and session secret | Full access to the data if leaked |

## Who might attack, and how

| # | Threat | Example | Controls in place | Still open |
|---|---|---|---|---|
| 1 | **Spoofing**: stolen or guessed staff password | Phishing, password reuse | Passwords hashed with bcrypt; sign-in limited to 10 tries per 15 minutes; **two-step sign-in** (6-digit code by email, expires in 10 minutes, 5 tries, stored hashed); new accounts need admin approval; forgot-password links are signed, expire in 30 minutes, work once, and sign the account out everywhere after a reset | `@byu.edu` addresses can't receive codes (the sign-in page says so); SES production access still needed for any address |
| 2 | **Tampering**: fake or edited results on the public site | Someone submits made-up field numbers | Field entries land as *pending*; only an editor or admin can approve them; public results are calculated from approved entries only; edit conflicts keep both versions so nothing is overwritten silently | None |
| 3 | **Tampering**: SQL injection or cross-site attacks | Malicious text in the inquiry form | All queries use Knex with bound values; CSRF tokens on every staff form; Helmet security headers and a content security policy; output escaped by EJS | None |
| 4 | **Repudiation**: someone changes or exports data and denies it | A staff member exports all contacts | Audit log records who approved, edited, published, exported or changed roles, and when; the app's database user can add audit rows but **cannot edit or delete them** | None |
| 5 | **Information disclosure**: data leaks | Database exposed to the internet; AI service sees private data | RDS is in private subnets, reachable only from the app's security group, over TLS, and encrypted at rest; HTTPS everywhere (HTTP redirects); CSV export is admin-only; AI receives only locally derived inquiry categories and standard reply text, never raw messages, beneficiary details or photos; photos without consent stay off the site | None |
| 6 | **Information disclosure**: leaked secrets | Password committed to GitHub | Database password and session secret live in AWS Secrets Manager, injected by Beanstalk; nothing secret in the repo; the app connects as `srca_app`, which can't change tables | Rotate the master database password at handoff |
| 7 | **Denial of service**: spam or floods | Bots flooding the inquiry form | Honeypot field, spam keyword check, 5 inquiries per 15 minutes per IP; sign-up limited to 5 per hour; load balancer and Auto Scaling (1–2 instances) | No web application firewall (AWS WAF adds about $5+/month) |
| 8 | **Elevation of privilege**: editor acts as admin | Editor tries to export the CRM or change roles | Every staff route checks the role on the server (`requireRole`); only admins see Users, Audit log and CSV export | None |
| 9 | **Lost data** | Database failure or bad deploy | RDS automated daily backups (7 days, point-in-time restore), deletion protection; previous app versions can be redeployed | Restore tested 3 Dec 2026 (point-in-time restore, about 10.5 minutes); row counts not yet compared; database runs in one Availability Zone |
| 10 | **Child safety and consent** | Photo of a child published without a guardian's consent | Consent recorded for each person shown, with who gave it and when; guardian consent required for children; withdrawing consent removes the item from the public site | None |

## Highest remaining risks

1. Two-step sign-in is built but not yet switched on in production.
2. Backup restore tested once (3 Dec 2026), but the restored data has not been checked row by row.
3. Email records (SPF, DKIM, DMARC) not set, so emails may land in spam or be spoofed.
