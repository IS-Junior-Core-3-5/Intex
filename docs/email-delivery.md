# Email delivery

## Production status

**Partial as of December 3, 2026.** The course deployment delivers email through Amazon SES.
SRCA has no sending domain or DNS operator. INTEX will prepare registration and operate DNS
during setup. SRCA needs to designate an account custodian for ownership, recovery, and renewal.
Completion requires an SRCA-owned sender, aligned SPF and DKIM, DMARC, and delivered
samples from the application.

| Check | Evidence |
|---|---|
| Production deployment | GitHub Actions deployed `c2a082658f8861288971fccb305e6f71a480a5ce`. The public health check returned HTTP 200 and `{"status":"ok","database":"rds"}`. [Deployment job](https://github.com/IS-Junior-Core-3-5/Intex/actions/runs/47224922091/job/144677086830) |
| Visible From | Existing Gmail messages show `no-reply@solomonrise.3-05.is404.net`. The December 2 [Beanstalk configuration snapshot](is404/beanstalk-saved-config.yml) records `EMAIL_PROVIDER=ses` and the same From address. A fresh Beanstalk API read requires AWS reauthentication. |
| DKIM | Gmail reported `dkim=pass` for `d=solomonrise.3-05.is404.net`, which matches the visible From domain. The selector observed in the headers resolves to Amazon SES in authoritative DNS. |
| SPF and envelope sender | Gmail reported `spf=pass` with `smtp.mailfrom` and Return-Path at `amazonses.com`. SPF therefore passes for Amazon's domain and is unaligned with the course From domain. Both TXT and MX queries for `bounce.solomonrise.3-05.is404.net` returned NXDOMAIN. |
| DMARC | Gmail's sampled authentication headers contain no DMARC result. Authoritative TXT lookups returned NXDOMAIN for `_dmarc.solomonrise.3-05.is404.net`, `_dmarc.3-05.is404.net`, and `_dmarc.is404.net`. |
| Course DNS | Cloudflare is authoritative for `is404.net`. The website CNAME points to the `us-east-1` Beanstalk endpoint. The proposed SRCA mail zone is separate and would be hosted in Route 53. |
| SES account and permissions | AWS CLI profile `intex` in `us-east-1` reports an expired session. Current production access, sending status, identity and custom MAIL FROM settings, and the Beanstalk role policy are pending a fresh AWS read. Existing messages prove past delivery to the sampled inbox, which can also occur in the SES sandbox. |
| Gmail placement | Among 12 pre-existing messages from the course sender inspected on December 3, 11 carried the Inbox label and one verification message carried the Spam label. The inbox samples included staff account notifications. These labels reflect the mailbox at inspection time. |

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

At the deployed source revision, the test suite and local HTTP checks passed with mocked SES.
The Get Involved acknowledgment and owner notification, General Contact staff notification,
staff sign-in code, and password reset link all used the configured From address in the
captured SES requests. The Gmail evidence above comes from previously delivered course mail.

## Register and hand off the domain

Register the chosen domain with SRCA as registrant in an SRCA-controlled AWS account. Route 53
creates a public hosted zone and delegates DNS to it during registration. The SRCA custodian
owns payment, renewals, MFA, and recovery. Use an existing SRCA-controlled email outside the new
domain for account recovery and registrant validation. The custodian can delegate DNS work to
INTEX during setup. [Route 53 registration and verification](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/domain-register.html)

| Domain candidate | December 3 screening |
|---|---|
| `solomonriseandcare-sb.org` | Recommended. The .org registry returned no record and public DNS returned NXDOMAIN. |
| `srca-solomonislands.org` | Shorter alternative. The .org registry returned no record and public DNS returned NXDOMAIN. |

Confirm the approved name and price using Route 53's availability check before placing the
order. Standard .org registration and renewal are $16/year. One Standard public hosted zone
adds $0.50/month, for about $22/year before DNS queries and taxes. Domain registration is
nonrefundable. The registrar may require the custodian to verify the registrant email.
[Route 53 registration prices](https://d32ze2gidvkk54.cloudfront.net/Amazon_Route_53_Domain_Registration_Pricing_20140731.pdf#page=8) · [Route 53 DNS prices](https://aws.amazon.com/route53/pricing/)

1. Once approved, confirm availability with `aws route53domains check-domain-availability`
   using `--domain-name` and `--region us-east-1`, or in the Route 53 console. Register the
   approved name and record the hosted zone ID, nameservers, renewal owner, and renewal date in
   the SRCA account inventory. Keep registrant contact details in the registrar.
2. Give the named INTEX operator temporary access to the SRCA hosted zone, scoped to the
   approved mail record names and types. Use the course account for the existing Beanstalk and
   SES sender during the transition. Create its SES domain identity there, then publish the
   supplied records in the SRCA zone. [Route 53 permissions](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/specifying-conditions-route53.html)
3. At handoff, have the SRCA custodian confirm access to the registration, hosted zone, renewal
   settings, and monitoring contact. Record who responds to SES sending issues while the app
   uses the course account. Remove temporary operator permissions when that work ends.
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
2. Open Amazon SES in the sending account and Region. Create or inspect a **Domain** identity for
   the exact From domain and enable 2048-bit Easy DKIM. Publish the three DNS-only CNAMEs exactly
   as SES provides them, including their destination suffixes. Set Custom MAIL FROM to
   `bounce.<sending-domain>` and publish its MX and SPF records below.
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

Substitute the confirmed sending domain and use the MX destination for the sending Region.
The examples below use `us-east-1`. Publish exactly one MX and one SPF TXT record on the
bounce name. Keep the apex mail service's SPF and MX records. Relaxed SPF alignment allows
`bounce.<sending-domain>` and the From domain to align when they share the same organizational
domain. [AWS custom MAIL FROM](https://docs.aws.amazon.com/ses/latest/dg/mail-from.html) · [AWS DMARC alignment](https://docs.aws.amazon.com/ses/latest/dg/send-email-authentication-dmarc.html)

| Name | Type | Value |
|---|---|---|
| Three selector names under `_domainkey.<sending-domain>` | CNAME | Three exact Easy DKIM destinations from the SES identity |
| `bounce.<sending-domain>` | MX | `10 feedback-smtp.us-east-1.amazonses.com.` |
| `bounce.<sending-domain>` | TXT | `v=spf1 include:amazonses.com ~all` |
| `_dmarc.<sending-domain>`, if a new record is needed | TXT | `v=DMARC1; p=none; adkim=r; aspf=r` |

Record the SES setting for MX failure. **Use default MAIL FROM** preserves delivery during an
MX failure but can fall back to Amazon's unaligned envelope sender. **Reject message** prevents
an unaligned fallback at the cost of mail delivery until the MX is usable again.

### Application settings

| Variable | Value or use |
|---|---|
| `EMAIL_PROVIDER` | `ses` |
| `AWS_REGION` | SES identity Region, currently planned as `us-east-1` |
| `MAIL_FROM` | Display name `Solomon Rise & Care` and address `no-reply@<sending-domain>` on the verified identity |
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
