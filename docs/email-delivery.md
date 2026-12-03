# Email delivery

How the system sends email, what it sends, and how to set it up on SRCA's own domain so messages
pass SPF, DKIM and DMARC instead of landing in spam.

**Status:** the application is ready; the AWS and DNS configuration is **not done**. Until it is,
the app logs each message to the server console and carries on.

## What the system sends

All sending goes through `src/services.js` using the Amazon SES API or SMTP through Nodemailer.
Messages include a branded HTML version and a plain-text version. The email footer uses the
website's published Contact and footer details.

| Message | Trigger | To | Code |
|---|---|---|---|
| Sign-in / sign-up code | Password accepted, or account requested | Staff member | `src/auth.js` |
| New inquiry notification | Public inquiry form submitted | Assigned owner (if any) | `routes/public.js` |
| Inquiry auto-reply | Public inquiry form submitted | The person who wrote in | `routes/public.js` |
| General Contact notification | General Contact form submitted | The contact address in the editable site content (default `solomonriseandcare@gmail.com`) | `routes/public.js` |
| Staff reply | Editor replies from the CRM | The contact | `routes/admin.js` |
| New account request | Sign-up submitted | Every active admin | `routes/admin.js` |
| Account approved | Admin approves a request | The new staff member | `routes/admin.js` |

Not sent by the application: newsletters and marketing. `newsletter_opt_in` is only stored on the
contact record, so SRCA can import it into a mailing tool later.

Sign-in codes go by email only. Text messages were removed on December 2, 2026: email has no
per-message or number-rental cost, and SES already covers it.

## How it is configured

Set these as Elastic Beanstalk environment properties. Store `SMTP_USER` and `SMTP_PASS` in
AWS Secrets Manager, not in the repository.

| Variable | Example | Notes |
|---|---|---|
| `SMTP_HOST` | `email-smtp.us-east-1.amazonaws.com` | SES SMTP endpoint for the region |
| `SMTP_PORT` | `587` | STARTTLS. Port 465 (implicit TLS) also works with nodemailer defaults |
| `SMTP_USER` | SES SMTP username | From the SES **SMTP settings → Create SMTP credentials** screen |
| `SMTP_PASS` | SES SMTP password | Shown once; store in Secrets Manager |
| `MAIL_FROM` | `Solomon Rise & Care <hello@srca.org>` | Must be on a verified SES identity/domain |
| `MAIL_REPLY_TO` | `solomonriseandcare@gmail.com` | Optional monitored mailbox. Defaults to the published contact email, and appears in the footer. |
| `PUBLIC_SITE_URL` | `https://solomonrise.3-05.is404.net` | Public origin used for the logo and email links. Defaults to the live site. |

Use `MAIL_FROM` to set the visible sender. Use a monitored sender address if your provider has
verified it. With a separate sending address, most email clients use Reply-To when recipients
click Reply. The internal General Contact notification uses the visitor's email for Reply-To
so staff can respond directly.

If the SES API and SMTP are both unconfigured, `sendEmail()` prints
`[email not sent: SMTP not configured] to=… subject="…"` and returns `false`. Forms still succeed;
the confirmation page explains that the CRM saved the message but the email notification failed.

SES SMTP credentials are **not** the same as an IAM access key. Create them from the SES console
so they are scoped to sending.

## Setup checklist

Do these in order. SRCA must own the AWS account and the domain (see
[running-costs.md](running-costs.md#account-ownership)).

1. **Choose the sending domain.** Prefer SRCA's real domain (for example `srca.org`) or a
   subdomain used only for mail (`mail.srca.org`). Do not send from a free mailbox address.
2. **Verify the domain in SES.** SES → **Verified identities** → **Create identity** → **Domain**.
   Turn on **Easy DKIM** (2048-bit). Verification can take up to 72 hours.
3. **Add the DKIM records.** SES shows three CNAME records
   (`<token>._domainkey.<domain>` → `<token>.dkim.amazonses.com`). Add all three exactly as shown.
4. **Add SPF.** One TXT record on the sending domain:
   `v=spf1 include:amazonses.com ~all`
   If SRCA already sends mail elsewhere, merge the includes into a single SPF record (only one
   SPF record per name is allowed) and stay under the 10-DNS-lookup limit.
5. **Add DMARC.** TXT at `_dmarc.<domain>`:
   `v=DMARC1; p=none; rua=mailto:dmarc@srca.org; adkim=s; aspf=s`
   Start with `p=none` and read the reports for two weeks. Then move to `p=quarantine`, and
   eventually `p=reject`. Use `p=quarantine` from the start only if SPF and DKIM already pass.
6. **Use a custom MAIL FROM (recommended).** In SES → **Verified identities → the domain →
   Custom MAIL FROM domain**, set `mail.<domain>`. SES gives an MX record and a TXT record for
   that subdomain. This makes SPF align with the visible From domain, which DMARC requires.
7. **Leave the SES sandbox.** New SES accounts can only send to verified addresses. Request
   **production access** in SES and describe the use: transactional sign-in codes and replies to
   people who contacted SRCA. Approval is usually within 24 hours.
8. **Create SMTP credentials** and store them in Secrets Manager, for example
   `srca-intex/production/smtp`.
9. **Set the Beanstalk environment properties** from the table above, then deploy or restart.
10. **Test** (next section) and save the evidence with the handoff.

### Example DNS records

Replace `srca.org` with the real domain. DKIM values come from SES and are different for every
domain — do not copy the placeholders.

```dns
; SPF
srca.org.                         TXT   "v=spf1 include:amazonses.com ~all"

; DKIM (three records, values from SES)
abc123._domainkey.srca.org.       CNAME abc123.dkim.amazonses.com.
def456._domainkey.srca.org.       CNAME def456.dkim.amazonses.com.
ghi789._domainkey.srca.org.       CNAME ghi789.dkim.amazonses.com.

; DMARC
_dmarc.srca.org.                  TXT   "v=DMARC1; p=none; rua=mailto:dmarc@srca.org; adkim=s; aspf=s"

; Custom MAIL FROM (values from SES)
mail.srca.org.                    MX    10 feedback-smtp.us-east-1.amazonses.com.
mail.srca.org.                    TXT   "v=spf1 include:amazonses.com ~all"
```

## Verify it works

1. **DNS is visible.** From any machine:
   `dig +short TXT srca.org`, `dig +short TXT _dmarc.srca.org`,
   `dig +short CNAME abc123._domainkey.srca.org`.
2. **SES says verified.** The identity shows **Verified** and DKIM **Successful**.
3. **Send a real message.** Use the site's Contact form with an address at Gmail, Outlook and a
   corporate domain. Confirm the auto-reply and the staff notification arrive.
4. **Read the headers.** In Gmail: **Show original**. Expect `spf=pass`, `dkim=pass`,
   `dmarc=pass`, and `comp-auth` aligned with the From domain. Save a screenshot or the header
   text as evidence.
5. **Check spam placement.** Repeat from a fresh address; check the spam folder. A first message
   from a new domain can take a few days of legitimate traffic to build reputation.
6. **Test sign-in.** Sign out and back in. The 6-digit code should arrive within a minute; the
   on-screen "test mode" code must **not** appear in production.
7. **Check bounces/complaints.** In SES, watch **Reputation metrics**. Keep the bounce rate under
   5% and the complaint rate under 0.1%; stop sending to hard-bounced addresses.

Useful external checks: MXToolbox (SPF/DKIM/DMARC lookups) and mail-tester.com (spam score).
Never paste real customer data into a third-party checker.

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `[email not sent: SMTP not configured]` in logs | `SMTP_HOST` missing on the environment | Set the four `SMTP_*` values and restart |
| `Email failed: Invalid login` | Wrong SMTP username/password, or IAM keys used instead of SES SMTP credentials | Recreate SMTP credentials and update Secrets Manager |
| `Email failed: Message rejected: Email address is not verified` | SES still in the sandbox | Verify the recipient for testing, or request production access |
| Messages arrive but go to spam | SPF/DKIM/DMARC missing or misaligned; new domain reputation | Complete steps 3–6; check headers; warm up slowly |
| DMARC fails while SPF and DKIM pass | From domain does not align; no custom MAIL FROM | Set the custom MAIL FROM subdomain, or send from the verified domain |
| Codes take minutes | SES throttling or a slow queue | Check SES sending limits; codes expire in 10 minutes, so ask the user to resend |
| `MAIL_FROM` rejected | Address not on a verified identity | Verify the domain, or use an address on it |
| Gmail marks the message as phishing | Authentication failed | Fix SPF/DKIM/DMARC; check the `Authentication-Results` header |

Logs: Elastic Beanstalk → **Logs → Request last 100 lines**, or **Download full logs** and read
`web.stdout.log` / `web.stderr.log` for `Email failed:` lines.

## Security notes

- Keep `SMTP_PASS` in Secrets Manager; never commit them. `.env.example`
  only shows the variable names.
- Send only from SRCA's verified domain so DKIM and DMARC align.
- The app never sends bulk mail. Sign-in codes are short-lived, single-use and stored hashed.
- A failed email never blocks a form submission; the message is still saved in the CRM so no
  inquiry is lost.
- Restrict who can read SES reputation metrics and SMTP credentials in IAM.

## Open items

| Item | Status |
|---|---|
| SES domain verification and DKIM | Not started |
| SPF, DMARC and custom MAIL FROM records | Not started |
| SES production access | Not started |
| SMTP settings in Beanstalk / Secrets Manager | Not started |
| End-to-end delivery test with saved headers | Not started |

The operator steps are repeated in [runbook.md](runbook.md#7-set-up-email-so-it-doesnt-land-in-spam).
