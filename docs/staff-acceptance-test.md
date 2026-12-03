# Staff acceptance test

The last handoff gate: an SRCA staff member, with **no developer help**, must do three everyday
tasks on the production site. If any task needs a developer, the handoff is not finished.

**Tester:** an SRCA staff member who will use the system (not the INTEX team).
**Account:** an **admin** account on production, with working email or SMS for the sign-in code.
**When:** after email delivery, backups and the accessibility fixes are in place.
**Time needed:** about 20 minutes.

Record the result below and attach screenshots. Do not use the demo accounts or local test data.

## Before you start

- [ ] The tester has their own admin account (not a shared or demo account).
- [ ] Email or SMS delivery works, so the 6-digit code arrives.
- [ ] The tester has read [admin-guide.md](admin-guide.md), or has it open.
- [ ] A developer is **not** in the room and does not touch the keyboard.
- [ ] There is at least one **pending** field entry to review, or the tester creates one in the
      field app on a phone.

## Task 1 — Publish a page update

**Goal:** change a sentence on a public page and make it visible to visitors.

1. Open the live site and click **Staff sign in**.
2. Enter the tester's email and password, then the 6-digit code.
3. Confirm the staff toolbar appears and the tester lands on the public homepage.
4. Open a public page whose text they are allowed to change (for example **About**).
5. Click **Edit mode** in the staff bar.
6. Click the sentence to change, type a small, clearly identifiable edit (for example add
   “(staff test)” at the end), then click away so it saves as a draft.
7. Confirm the status says the change is saved as a draft.
8. Click **Publish changes**.
9. Open the page in a private/incognito window (or on a phone not signed in) and confirm the edit
   is visible.
10. Undo the test text and publish again, so the live page is left clean.

**Pass criteria**

- [ ] Sign-in needed the password **and** the code.
- [ ] The edit saved as a draft before publishing.
- [ ] **Publish changes** worked without a developer.
- [ ] A signed-out visitor saw the published text.
- [ ] The page was restored afterwards.

**Evidence:** screenshots of the draft state, the published page, and the signed-out view; the
audit log should show `save_draft` and `publish` for the tester.

## Task 2 — Approve a field entry

**Goal:** review a pending field entry and make it count in public results.

1. Go to **Field entries** in the staff menu.
2. Open a **Pending** entry.
3. Check the date, project, note, numbers and photos.
4. Confirm consent is recorded for every person shown in the photos. If it is missing, **do not
   approve** — reject or ask the field worker to fix it.
5. Click **Approve entry**.
6. Confirm the confirmation message says the entry now counts in public results.
7. Open a public results page (for example **Impact**) and confirm the approved numbers appear.
8. If two versions of the same entry were shown, confirm the other version was rejected
   automatically and is not counted twice.

**Pass criteria**

- [ ] The tester found the pending entry without help.
- [ ] Consent was checked before approval.
- [ ] **Approve entry** worked.
- [ ] The public results changed to include the entry (allow for caching; hard-refresh).
- [ ] A conflict, if present, did not double-count.

**Evidence:** screenshot before and after, the confirmation message, and the public result; the
audit log should show `approve` for the entry.

## Task 3 — Export the CRM

**Goal:** produce a CSV of contacts for a legitimate SRCA purpose and show that the export is
logged.

1. Go to **Inquiries (CRM)**.
2. Click **Export contacts as CSV** (admins only).
3. Open the downloaded file in a spreadsheet application.
4. Confirm it contains the expected columns and a sensible number of rows.
5. Return to **Audit log** and find the export entry: the tester's name, the time, and the number
   of contacts exported.
6. Store the file only where SRCA keeps donor data, and delete the test copy afterwards.

**Pass criteria**

- [ ] The tester found and used the export without help.
- [ ] The CSV opened and contained the expected columns/rows.
- [ ] The audit log recorded the export, who did it and when.
- [ ] The test copy was deleted.

**Evidence:** a redacted screenshot of the CSV header and row count, plus the audit-log row.
**Do not attach real contact data to this document.**

## Optional checks

These are not part of the three required tasks but catch common handoff problems:

- [ ] An **editor** account can reply to an inquiry but cannot see the export button or the Users
      and Audit log menus.
- [ ] **Withdraw consent** removes a photo/story from the public site.
- [ ] The field app records an entry with no signal and syncs when signal returns.
- [ ] A wrong sign-in code is rejected, and **Send a new code** works.
- [ ] Signing out ends the session; the Back button does not restore staff pages.

## Result

| Task | Result | Time | Notes / what needed help |
|---|---|---|---|
| 1. Publish a page update | Pass / Fail | | |
| 2. Approve a field entry | Pass / Fail | | |
| 3. Export the CRM | Pass / Fail | | |

**Overall:** Pass / Fail

## Problems found

| # | Task | What happened | Severity | Fixed / accepted by |
|---|---|---|---|---|
| 1 | | | | |
| 2 | | | | |
| 3 | | | | |

A **Fail** on any required task means the handoff is not complete. Fix the problem, update the
admin guide if the instructions were unclear, and run the test again with a staff member.

## Sign-off

| Role | Name | Signature | Date |
|---|---|---|---|
| SRCA staff tester | | | |
| SRCA executive / director | | | |
| INTEX team lead (observer, not helper) | | | |

Attach: screenshots for each task, the redacted CSV header, the audit-log rows, and any problem
notes. Link this record from [handoff.md](handoff.md#sign-off).
