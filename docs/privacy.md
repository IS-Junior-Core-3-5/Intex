# Privacy

What personal information the SRCA system collects, why, who can see it, how long it is kept, and
what is still missing for a clean handoff.

The public policy is published at **`/privacy`** and its text is editable in the staff site. This
page is the internal companion: the data inventory and the engineering gaps behind that policy.

## Principles

- Collect only what SRCA needs to reply, report results and prove consent.
- Tell people what happens to their message before they send it.
- Publish photos and stories only with recorded consent.
- Give staff the least access they need, and log what they change or export.
- Do not send beneficiary data or photos to AI or advertising services.

## Data inventory

| Data | Where it lives | Why | Who can see it |
|---|---|---|---|
| Name, email, phone, organisation, role, country/region | `contacts` | Reply to inquiries; keep a partner/donor record | Signed-in staff (admin, editor) |
| Inquiry type, message, giving range, university programme, source page | `inquiries`, `inquiry_pillars`, `inquiry_support_types` | Route and answer the inquiry | Signed-in staff |
| Consent to be contacted, newsletter opt-in, partner-listing flag | `contacts`, `inquiries` | Know what is permitted | Signed-in staff |
| Staff name, email, phone, password hash, role, active flag | `staff_users` | Sign-in and role-based access | Admins (users screen); password hashes never leave the server |
| Session ID and session data | `sessions` | Keep staff signed in | Server only |
| Field visits, notes, coordinates, metrics | `field_entries`, `entry_metrics` | Report programme results | Signed-in staff; approved aggregates become public |
| Photos and captions | `photos` | Show the work | Staff; public only when approved **and** linked to active consent |
| Person name, minor flag, guardian name, consent date, withdrawal | `consents`, `photo_consents` | Prove consent; support withdrawal | Signed-in staff |
| Stories | `stories` | Public updates | Staff; public when published with consent |
| Page drafts and published text | `page_versions` | Edit the site with history | Signed-in staff; published text is public |
| Who changed/exported what, when | `audit_log` | Accountability and incident review | Admins |

Public pages show only approved field results, consented photos and published stories. They never
show contact details, inquiry text, consent records or the audit log.

## Consent

### Partnership and involvement forms

The inquiry form has a **required** checkbox:

> I agree that SRCA may contact me about this message. See our privacy policy.

The server rejects the form unless `consent === 'yes'` and stores
`inquiries.consent_to_contact = true` (a `CHECK` constraint enforces the value). The newsletter is
a **separate, unticked** opt-in. Repeated submissions are merged into one contact by email.

### General Contact form

The Contact form discloses that the message is stored in the staff CRM and links to the privacy
policy, but it has **no consent checkbox** and it currently writes
`consent_to_contact = true`. This is the main privacy gap.

**Recommended fix (choose one and record the decision):**

1. Add a required consent checkbox, matching the inquiry form; or
2. Treat a general message as a request for a reply and record that legal basis in the policy,
   without implying broader marketing consent.

Option 1 is the clearest and is a small template + route change.

### Photos and stories

- Field staff record a consent entry before a photo can be published: person's name, whether they
  are a minor, guardian's name, and the date.
- The database rejects a minor's consent without a guardian name
  (`CHECK (NOT is_minor OR guardian_name IS NOT NULL)`).
- A photo is public only when it has at least one **active** consent. Withdrawing consent stamps
  `withdrawn_at` and moves linked stories back to draft, so they disappear from the public site.
- Staff can review consent status under **Consent** in the staff site.

## Data minimisation

- Phone and state/region are optional; only email and country are required.
- The app derives inquiry type, pillar categories and fixed keyword signals locally. When a reply
  provider is enabled, it receives only those categories and standard reply text to draft wording;
  it does not receive the message, giving range, names, contact details, beneficiary data, photos
  or consent records. AI output is a suggestion; staff edit and send replies themselves.
- If `AI_API_KEY` is unset, keyword rules run locally and no data leaves the server.
- Field photos are resized on the device before upload, which keeps storage and transfer small.
- No analytics, advertising pixels, social widgets or third-party fonts. The only runtime
  third-party requests are the map tiles described below.

## Cookies and similar storage

| Storage | Purpose | Details |
|---|---|---|
| `connect.sid` session cookie | Keep staff signed in; protect forms with CSRF tokens | `httpOnly`, `sameSite=lax`, `secure` in production, 8-hour lifetime |
| Field app IndexedDB / service worker | Queue entries and photos while offline | On the field worker's own device; entries remain until they sync. Clear browser/app data when a phone is reassigned |
| No analytics or ad cookies | — | None used |

Public visitors who never sign in do not get a session cookie for tracking. CSRF protection for
public forms uses a token tied to the request/session, not advertising identifiers.

## Third parties

| Provider | Data | When | Notes |
|---|---|---|---|
| AWS (Elastic Beanstalk, RDS, Secrets Manager, CloudWatch, SES) | All application data and email | Always | Hosting and email processor; SRCA must own the account |
| OpenStreetMap tile server | IP address, requested tile coordinates | Only on pages with the impact map | Free map tiles; attribution is shown |
| Open-Meteo | Approximate coordinates of Honiara/Auki/Gizo | When weather is requested | No account, no personal data |
| Amazon Bedrock (optional) | Locally derived inquiry type and pillar categories, standard reply text | Only if `AI_PROVIDER=bedrock` | No message text, contact details, photos or beneficiary data |
| Anthropic (optional) | Locally derived inquiry type and pillar categories, standard reply text | Only if `AI_PROVIDER=claude` and `AI_API_KEY` is set | No message text, contact details, photos or beneficiary data |
| Twilio (optional) | Phone number and sign-in code | Only if SMS codes are enabled | Email codes avoid this processor |

There is no data-sharing agreement in the repository. Before launch, SRCA should confirm that its
AWS, Anthropic and Twilio terms cover its use, and record them in the handoff.

## Access, security and accountability

- Two staff roles: **editor** (reply, review, publish, consent) and **admin** (everything, CSV
  export, users, audit log). The read-only `viewer` role was removed.
- Staff sign in with a password plus a 6-digit one-time code (email or SMS). Codes expire in 10
  minutes, allow 5 tries and are stored as keyed hashes. Sign-in is rate limited.
- Every staff form carries a CSRF token; sessions are regenerated on sign-in.
- The audit log records sign-ins, replies, notes, approvals, publishes, consent withdrawals, role
  changes, account decisions and CRM exports. The app's database role can insert but not update or
  delete audit rows (`db/roles.sql`).
- The database is private, encrypted at rest and reached only by the app. Secrets live in AWS
  Secrets Manager.

## Retention

There is **no automated retention or purge job** in the code. Records remain until someone
deletes them, and there is no delete screen for contacts or inquiries. That is acceptable for a
small CRM but needs a written schedule before launch.

Recommended schedule (agree with SRCA and put it in the public policy):

| Data | Suggested retention | Action |
|---|---|---|
| Spam inquiries | 30 days | Delete or keep only the spam flag |
| Closed inquiries with no ongoing relationship | 24 months | Delete contact + inquiry, or anonymise |
| Active donor/partner contacts | While the relationship lasts | Review yearly |
| Field entries and metrics | Indefinite | Public results depend on history |
| Photos and consent records | While used publicly, plus 12 months after withdrawal | Keep consent proof; remove public use immediately |
| Audit log | 24 months minimum | Archive, then delete; never edit in place |
| Expired sessions | 30 days | Purge `sessions` where `expired < now()` |
| Database backups | 7 days (RDS setting) | Automatic |

If SRCA adopts a schedule, add a small scheduled job or a documented manual query; do not rely on
memory.

## Individual rights

SRCA's contact address handles access, correction and deletion requests:

1. The request arrives through **Contact us** and lands in the CRM.
2. An admin finds the contact by email and reviews linked inquiries, notes and consents.
3. Correct details in the CRM; for deletion, remove the contact (cascades to inquiries) or
   anonymise it, and withdraw any consent.
4. Record the action in the audit log and reply to the person.

The public policy already tells people they can ask to see, correct or delete their information.
Withdrawal of photo/story consent has a dedicated staff action and takes effect immediately.

## Gaps and actions

| # | Gap | Risk | Action |
|---|---|---|---|
| 1 | General Contact form has no consent checkbox but stores `consent_to_contact = true` | Consent is implied, not explicit | Add a checkbox or document the legal basis; update the policy |
| 2 | No retention/purge job and no delete screen | Data kept indefinitely; rights requests need SQL | Agree a schedule; add a documented deletion procedure |
| 3 | No signed data-processing terms on file | Unclear processor obligations | Record AWS/Anthropic/Twilio terms in the handoff |
| 4 | Audit log has no retention or archive step | Unbounded growth; old data kept | Add a yearly archive/delete step |
| 5 | Demo accounts and sample data exist in the repo | Accidental use in production | Remove demo accounts and sample personal data before launch |
| 6 | Privacy policy text is editable by staff | Policy could drift from practice | Review the policy at each release; keep this page in sync |
| 7 | Restored backups contain personal data | Copies outside the live controls | Keep drill instances private and delete them after evidence is saved |

See [handoff.md](handoff.md#open-items-before-sign-off) for owners and evidence, and
[backups.md](backups.md) for handling restored data.
