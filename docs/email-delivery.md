# Email delivery

## Production status

**Requirement accepted on December 3, 2026.** The website sends through Amazon SES as
`no-reply@solomonriseandcare-sb.org`. Gmail received a staff sign-in code in Inbox with SPF,
DKIM, and DMARC passing. Controlled delivery checks for Get Involved and General Contact
have been submitted. The project custodian accepted the configuration and delivered Gmail
samples, and chose to skip further staff-mailbox checks. Staff notification recipient headers
and placement remain unverified. Registration and DNS are held in the interim custodian's
AWS account for later handoff to SRCA.

| Check | Evidence |
|---|---|
| Production deployment | Beanstalk deployed `081e595f5827a515b7b4a1949c4dca2b3f7b4939` and reported Ready and Green after the sender update. [Deployment run](https://github.com/IS-Junior-Core-3-5/Intex/actions/runs/47232186158) |
| Visible From | The deployed configuration uses `EMAIL_PROVIDER=ses`, `AWS_REGION=us-east-1` and `MAIL_FROM=Solomon Rise & Care <no-reply@solomonriseandcare-sb.org>`. Gmail received the login code with that From address. |
| DKIM | SES verified the SRCA identity, with 2048-bit Easy DKIM signing enabled and status `SUCCESS`. Gmail reported `dkim=pass` for `d=solomonriseandcare-sb.org`, aligned with the visible From. |
| SPF and envelope sender | SES custom MAIL FROM `bounce.solomonriseandcare-sb.org` reports `SUCCESS`. Gmail reported `spf=pass` for the same envelope sender domain, aligned with the visible From under relaxed SPF alignment. |
| DMARC | Public DNS serves `v=DMARC1; p=none; adkim=r; aspf=r`. Gmail reported `dmarc=pass` for `header.from=solomonriseandcare-sb.org`. |
| Website domain | Cloudflare is authoritative for `is404.net`. The website CNAME points to the `us-east-1` Beanstalk endpoint. Route 53 hosts the SRCA mail domain separately. |
| SES account and permissions | In the course account's `us-east-1` Region, SES reports production access granted, sending enabled, and enforcement status `HEALTHY`. An IAM simulation allowed the live Beanstalk role `srca-intex-preview-web` to call `ses:SendEmail` on both sender identities. |
| Current service checks | The single-instance configuration update briefly returned HTTP 502 during restart. After recovery, `/health`, `/admin/login`, `/get-involved`, and `/contact` all returned HTTP 200. The health endpoint reported RDS connectivity. |

## Recipient delivery evidence

On December 3, 2026 at **5:01:45 p.m. MST**, a staff member signed in through
`/admin/login`, received the six-digit verification email in **Gmail Inbox**, and
confirmed the code worked. The recipient headers showed:

```text
From: Solomon Rise & Care <no-reply@solomonriseandcare-sb.org>
Return-Path domain: bounce.solomonriseandcare-sb.org
Gmail SPF: pass, smtp.mailfrom domain bounce.solomonriseandcare-sb.org
Gmail DKIM: pass, signing domain solomonriseandcare-sb.org
Gmail DMARC: pass, header.from solomonriseandcare-sb.org
Placement: Inbox
```

At **5:09:42 p.m. MST** on December 3, the approved Get Involved submission returned
`/thanks?kind=inquiry`. Its visitor acknowledgment reached Gmail Inbox from
`no-reply@solomonriseandcare-sb.org`, with `spf=pass`, `dkim=pass`, and `dmarc=pass`.
SPF used `bounce.solomonriseandcare-sb.org` and DMARC aligned with the SRCA From domain.
The assigned-owner notification's receiving headers and placement await staff mailbox access.

The approved General Contact test `INTEX-DLV-20261203-1705` was submitted through a normal
form session. It returned `/thanks?kind=contact`, which indicates the CRM save succeeded and
the mail provider accepted the staff notification. The saved test inquiry was also confirmed
in the staff CRM. Recipient headers and Inbox or Spam placement for that staff mailbox are
pending inspection. No General Contact visitor acknowledgment was added.

Before cutover, 11 of 12 sampled course-sender messages carried Gmail's Inbox label.
One verification message carried the Spam label. The new sender evidence covers the staff login and inquiry acknowledgment samples. Gmail's placement can vary across messages and recipients.

## What the system sends

All email goes through `src/services.js`. It uses the SES v2 API with the instance role when
`EMAIL_PROVIDER=ses`, and supports SMTP for explicitly configured alternative environments.
Messages contain branded HTML and a plain-text version.

| Message | Trigger and recipient | Code |
|---|---|---|
| Get Involved acknowledgment | `POST /get-involved` saves a valid submission, then sends the visitor a fixed acknowledgment. | `routes/public.js` |
| Get Involved owner notification | The same route notifies the saved owner if triage did not flag the inquiry as spam and the owner is an active, approved admin or editor. | `routes/public.js` |
| General Contact notification | `POST /contact` saves the message and emails the published Contact Us address, with the visitor as Reply-To. Confirm separately whether General Contact should also acknowledge the visitor by email. | `routes/public.js` |
| Sign-in and sign-up codes | Staff sign-in or sign-up sends a six-digit code to the staff member. | `src/auth.js` |
| Password reset and change notice | Staff password reset sends the reset link and, on success, a password-changed notice. | `routes/password-reset.js` |
| Account request and approval | A signup request notifies active admins. Approval notifies the new staff member. | `routes/admin.js` |
| Staff reply | A staff member sends a reply from the CRM to the contact. | `routes/admin.js` |

The newsletter opt-in is stored on the contact record for future use. The app sends transactional
email only. Staff verification codes are short-lived, single-use, and stored hashed.

At application revision `c2a0826`, the test suite and local HTTP checks passed with mocked SES.
The Get Involved acknowledgment and owner notification, General Contact staff notification,
staff sign-in code, and password reset link all used the configured From address in the
captured SES requests. Staff sign-in also has live recipient evidence above. Controlled form submissions use the approved visitor and staff recipients. Recipient evidence is recorded above.

## Register and hand off the domain

On December 3, 2026, Route 53 completed the approved $16, one-year registration for
`solomonriseandcare-sb.org` in AWS account ending in `8700`. The standalone account also hosts
the INTEX deployment. Contact privacy is enabled. Registration expires December 3, 2027,
and auto-renew was left off for the approved one-year order. The Standard public hosted zone
costs $0.50/month plus DNS queries and applicable taxes. Route 53 confirmed registrant
email verification on December 3.
[Route 53 registration prices](https://d32ze2gidvkk54.cloudfront.net/Amazon_Route_53_Domain_Registration_Pricing_20140731.pdf#page=8) · [Route 53 DNS prices](https://aws.amazon.com/route53/pricing/)

1. Keep the hosted zone ID, nameservers, renewal owner, and renewal date in the account inventory.
   Keep personal contact fields in the registrar. The public hosted zone is
   `Z0546317V8AZ2F8T6W4X`.
   [Route 53 registration and verification](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/domain-register.html)
2. Create the new sender identity in the AWS account running the current Beanstalk app and SES.
   Publish the supplied records in the hosted zone in the custodian's AWS account. If a separate
   INTEX operator needs DNS access, scope it to the approved record names and types.
   [Route 53 permissions](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/specifying-conditions-route53.html)
3. At handoff, transfer the registration to SRCA's AWS account and migrate the hosted zone.
   Copy the zone records, update registrar delegation to the new nameservers, and verify DNS
   and delivery before retiring the old zone. Have the SRCA custodian confirm recovery, renewal,
   DNS editing, and monitoring access. Remove temporary operator permissions after acceptance.
   [Route 53 account transfer](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/domain-transfer-between-aws-accounts.html) · [Hosted zone migration](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/hosted-zones-migrating.html)
4. Before retiring the course environment, verify the same From domain in SRCA's SES account.
   Publish its DKIM selectors alongside the course selectors and use a separate bounce name
   for the new identity so either sending account can be checked during the transition.
   Verify SRCA's SES production access, switch the runtime, and repeat the delivery checks
   before removing the course SES identity and its DNS records.
   [SES DKIM across accounts](https://docs.aws.amazon.com/ses/latest/dg/troubleshoot-dkim.html)

## Configure the SRCA sender

1. Confirm that the approved SRCA domain is registered, that its hosted zone is authoritative,
   and that INTEX can publish the mail records. Record any existing MX, SPF, DKIM and DMARC
   settings, including inherited DMARC policy. Use an unused bounce subdomain and preserve any
   existing mail services.
2. Open the staged SES identity in the course account in `us-east-1`. Check that its three
   Easy DKIM values still match the table below. Publish all three CNAMEs, then publish MX and
   SPF for the custom MAIL FROM name, `bounce.solomonriseandcare-sb.org`.
3. Reuse the effective DMARC policy if it already supports the planned SPF alignment. If strict
   SPF alignment is in effect, coordinate the policy change or sender subdomain with the domain
   administrator. For a new policy, start with `p=none` and relaxed SPF and DKIM alignment.
   Add `rua` once SRCA confirms a reporting mailbox and any required external reporting
   authorization. Review reports before tightening enforcement.
4. Verify the SES identity and account state. Wait for the identity to be verified for sending,
   DKIM to show `SUCCESS` with signing enabled, and custom MAIL FROM to show `SUCCESS`.
   Confirm SES `ProductionAccessEnabled` and `SendingEnabled` are both true in the same account
   and Region. If access is required, submit an authorized **Transactional** request with SRCA's
   confirmed website and monitored operational contact. Document how consent, bounces and
   complaints are handled. [AWS production access](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html)
5. Confirm the Beanstalk instance profile can call `ses:SendEmail` for the new SES identity and
   From address. Check resource and From-address restrictions before cutover. Keep the API transport
   and update the visible From in Beanstalk once the new identity and records are ready.
   Save the prior sender value for rollback. If sending fails after cutover, restore that value
   and verify Beanstalk health and mail flow.

### DNS changes to prepare

On December 3, 2026, Route 53 marked change `C007764935EVLMSNN4D9S` in sync.
The .org registry delegates the domain to all four expected nameservers. Cloudflare, Google,
and Quad9 returned all six records below. Relaxed SPF alignment allows the bounce name and
the From domain to align because they share the same organizational domain.
[AWS custom MAIL FROM](https://docs.aws.amazon.com/ses/latest/dg/mail-from.html) · [AWS DMARC alignment](https://docs.aws.amazon.com/ses/latest/dg/send-email-authentication-dmarc.html)

| Name | Type | Value |
|---|---|---|
| `iniubcdo7luo4krmmhsbhauf5iwc2pag._domainkey.solomonriseandcare-sb.org` | CNAME | `iniubcdo7luo4krmmhsbhauf5iwc2pag.dkim.amazonses.com.` |
| `nryrnj34ymvq7g2c24aqzuuphhsq3haw._domainkey.solomonriseandcare-sb.org` | CNAME | `nryrnj34ymvq7g2c24aqzuuphhsq3haw.dkim.amazonses.com.` |
| `c4an2ksbwpto2earic43i2u5cv2vzhi7._domainkey.solomonriseandcare-sb.org` | CNAME | `c4an2ksbwpto2earic43i2u5cv2vzhi7.dkim.amazonses.com.` |
| `bounce.solomonriseandcare-sb.org` | MX | `10 feedback-smtp.us-east-1.amazonses.com.` |
| `bounce.solomonriseandcare-sb.org` | TXT | `v=spf1 include:amazonses.com ~all` |
| `_dmarc.solomonriseandcare-sb.org`, if a new record is needed | TXT | `v=DMARC1; p=none; adkim=r; aspf=r` |

The SES identity uses **Use default MAIL FROM** on MX failure. This preserves
sending if the bounce MX later becomes unavailable. SES can then fall back to its own envelope
sender, so SPF alignment would be lost until the custom MAIL FROM recovers. Confirm that the
custom MAIL FROM is successful before switching the website's sender.

### Application settings

| Variable | Value or use |
|---|---|
| `EMAIL_PROVIDER` | `ses` |
| `AWS_REGION` | SES identity Region, `us-east-1` |
| `MAIL_FROM` | Set `Solomon Rise & Care <no-reply@solomonriseandcare-sb.org>` after the identity and DNS checks pass |
| `MAIL_REPLY_TO` | Optional monitored reply mailbox. Defaults to the published contact email. General Contact notifications override it with the visitor's address. |
| `PUBLIC_SITE_URL` | Public website origin for email links and logos. The mail domain can be configured independently of the website. |

The SES API uses the Beanstalk instance profile. For environments that explicitly use SMTP,
keep SMTP credentials in a secrets store and configure a verified `MAIL_FROM`.

## Verify production delivery

1. Read the Beanstalk properties and deployed version. Retrieve the SES account and identity with
   `aws sesv2 get-account` and `aws sesv2 get-email-identity --email-identity <sending-domain>`
   in the app's account and Region. Query all three DKIM CNAMEs, the custom MAIL FROM MX and TXT,
   and DMARC at the appropriate owner using the authoritative nameservers and a public resolver.
2. Get explicit approval for the exact test mailbox addresses and the application sends.
   Verify the Get Involved route's eligible assigned staff recipient and the configured General
   Contact recipient before submitting live forms. Use synthetic test data and a distinct test
   marker. Confirm test routing before touching any live recipient setting.
3. Submit Get Involved with an approved visitor address and verify the acknowledgment and
   assigned-owner notification. Submit General Contact and verify its staff notification and
   visitor Reply-To. Include a visitor acknowledgment only if that behavior has been approved
   and implemented. Use an approved staff account to confirm sign-in code delivery without
   exposing the code. Test any additional required notification through its normal entry point.
4. In Gmail use **Show original**, or use the recipient provider's equivalent. Verify
   `spf=pass` for the custom MAIL FROM under the SRCA domain, `dkim=pass` with an aligned
   signing domain, and `dmarc=pass` for the visible From. Check Inbox and Spam for each
   delivered sample and record the provider, timestamp, application path, From domain,
   MAIL FROM domain, DKIM signing domain, authentication results, and placement.
5. Keep a redacted evidence record. Omit message bodies, visitor and staff addresses, account
   codes, reset URLs, and secrets. Monitor SES reputation and investigate any bounces or
   complaints. Authentication helps delivery, and the recipient provider still decides whether
   a message goes to the inbox or Spam. [Gmail sender guidelines](https://support.google.com/mail/answer/81126)

## Troubleshooting

| Symptom | Check |
|---|---|
| `SES email unavailable: configure a verified MAIL_FROM address` | Confirm the Beanstalk From property and verified SES identity. |
| `Email failed: AccessDeniedException` | Check the instance role, sending identity ARN and any From-address restriction. |
| `Email failed: MessageRejected` | Check the identity and account state, including sandbox recipient restrictions. |
| `Email failed: MailFromDomainNotVerifiedException` | Check the configured custom MAIL FROM Region and its authoritative MX and SPF records. |
| SPF and DKIM pass but DMARC does not | Confirm DMARC policy discovery and check SPF envelope and DKIM signing alignment with the From domain. |
| Email is missing or in Spam | Check the recipient's Spam folder and headers, SES metrics, and Beanstalk logs. Compare the outcome with an approved mailbox at another provider if available. |

The [handoff](handoff.md#email-summary) identifies the outstanding sign-off items.
