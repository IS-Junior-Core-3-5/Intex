# Accessibility

Target: **WCAG 2.2 Level AA** for the public site, staff site and field app.

This page records what is already implemented, what still needs testing, and how to run the audit.
A formal audit has **not** been completed, so the status is **Partial**, not “certified”.

## What is implemented

| WCAG area | Implementation | Where |
|---|---|---|
| **Language and titles** | `<html lang="en">`; every page has a unique `<title>` with the site name; one `<h1>` per page | `views/partials/head.ejs`, page views |
| **Landmarks** | `header`, `nav` (`aria-label="Main"`), `main id="main"`, `footer`; admin and field variants | `views/partials/*-header.ejs`, `views/field/app.ejs` |
| **Skip link** | “Skip to content” is the first focusable item and appears on focus | `views/partials/site-header.ejs`, `public/css/site.css` |
| **Visible focus** | 3px `:focus-visible` outline with offset; gold on dark headers, blue on white | `public/css/site.css` |
| **Contrast** | Measured pairs: ink/white **13.00:1**, blue/white **10.29:1**, white/blue **10.29:1**, ink/gold **7.28:1**, gold focus on blue **5.77:1**, light blue/ink **11.24:1** — all above the 4.5:1 text and 3:1 non-text minimums | Colour tokens in `public/css/site.css` |
| **Resizable text and reflow** | `rem`/`clamp()` sizing, 31 media queries, no `user-scalable=no`, no fixed-width body; layout reflows to one column on phones | `views/partials/head.ejs`, `public/css/site.css` |
| **Keyboard** | Menu is a real button with `aria-expanded`; Escape closes the dropdown and returns focus; no drag-only control (photo crop uses range inputs); native form controls throughout | `public/js/site.js` |
| **Forms** | Every input has a `<label>`; related checkboxes use `fieldset`/`legend`; `autocomplete` tokens on name/email/phone/country; required fields marked; errors use `aria-invalid` and `aria-describedby` | `views/partials/inquiry-form.ejs`, `views/public/contact.ejs`, `views/admin/login.ejs` |
| **Error handling** | Error summary with `role="alert"`, focused on load, linking to each field; inline error text tied to its input | `public/js/site.js`, form partials |
| **Status messages** | `role="status"` / `aria-live="polite"` for edit mode, network state, map count and photo status | `views/partials/site-header.ejs`, `views/field/app.ejs`, `views/public/impact.ejs` |
| **Images** | Content images have `alt`; the decorative weave uses `role="presentation"`; logo alt is the organisation name; width/height set to avoid layout shift | `views/` |
| **Tables** | Real `<table>` markup with `<thead>` and `<th>`; most admin tables use `scope="col"` (the consent table still needs it) | `views/admin/*.ejs` |
| **Motion** | `prefers-reduced-motion: reduce` disables transitions and animation | `public/css/site.css` |
| **Target size** | Primary buttons `min-height: 48px`; small buttons and most controls `min-height: 44px`; inline text links are exempt | `public/css/site.css` |
| **Authentication** | Password managers allowed (`autocomplete="username"` / `"current-password"`); one-time code uses `autocomplete="one-time-code"`, `inputmode="numeric"`; codes can be pasted; no puzzle or memory test | `views/admin/login.ejs`, `views/admin/verify-code.ejs` |
| **Consistent help** | “Contact us” is linked in the main navigation/footer on public pages; staff help is in the admin guide | `views/partials/site-header.ejs`, `views/partials/site-footer.ejs` |
| **No unexpected context change** | Navigation and filter controls act on submit/click, not on focus; the map does not zoom on scroll (`scrollWheelZoom: false`) | `public/js/impact-map.js` |

The smoke test suite also asserts that forms expose labels/errors and that the public site renders
its landmarks. It does **not** replace an accessibility audit.

## Known gaps and risks

| # | Item | Why it matters | Action |
|---|---|---|---|
| 1 | No completed axe/Lighthouse audit | Automated checks catch missing names, roles and contrast regressions | Run the audit below and attach results |
| 2 | No screen-reader test on record | Focus order, map and inline editing cannot be judged from code alone | Test with NVDA (Windows) and VoiceOver (macOS/iOS) |
| 3 | Custom banner images use generic alt text (“Homepage banner photo”) | Alt text would not describe the actual photo | Require a caption/alt when staff upload a banner, or mark the banner decorative when the heading repeats it |
| 4 | Impact map | Leaflet is keyboard-operable in principle, but markers, popups and the project list need a manual check | Test Tab/Enter/Escape, zoom buttons and the fallback list; add instructions if needed |
| 5 | Inline edit mode | Staff-only; click-to-edit controls may not expose state to assistive technology | Verify `aria-pressed` and focus movement; provide the standard admin forms as the accessible path |
| 6 | Field app fixed footer | May cover the last form control on small screens | Check at 320×568 and with the on-screen keyboard open; add bottom padding if needed |
| 7 | Admin data tables have no `<caption>`, and the consent table's headers lack `scope` | Screen readers get less context when navigating tables | Add captions and `scope="col"` when tables are next edited |
| 8 | Long error lists | Focus goes to the summary; very long forms may need a “skip to field” aid | Confirm the summary links work in every form |
| 9 | PDF/office documents | Any linked documents (for example the annual report) need accessible versions | Audit linked PDFs before publishing |

## Audit plan

Run this before sign-off. Record pass/fail and attach the report to the handoff.

### 1. Automated

1. Open each template in a browser: `/`, `/about`, `/our-work`, a pillar page, `/impact`,
   `/get-involved`, `/contact`, `/privacy`, `/admin/login`, `/admin/inquiries`, `/admin/consents`,
   `/admin/users`, `/admin/audit`, `/field`.
2. Run **axe DevTools** (or the axe CLI) and **Lighthouse → Accessibility** on each.
3. Fix every serious/critical finding; re-run until clean. Keep the before/after scores.

### 2. Keyboard only

Put the mouse away and complete each task with Tab, Shift+Tab, Enter, Space and Escape:

- Skip link appears and moves focus to `<main>`.
- Open and close the mobile menu, including with Escape.
- Submit the inquiry form with a deliberate error, follow the error summary link, fix it, submit.
- Sign in with email, password and one-time code.
- Use the impact map and the project list.
- In the field app, create an entry, attach a photo and sync.

Check that focus is always visible and never trapped.

### 3. Screen reader

With NVDA + Firefox (Windows) or VoiceOver + Safari (macOS/iOS):

- The page title, headings and landmarks are announced in a sensible order.
- Form labels, hints and errors are read with the field.
- The map announces its purpose and the project list is usable without the map.
- Status messages (saved, syncing, error) are announced.

### 4. Visual

- Browser zoom at **200%** and **400%**: no horizontal scrolling on a 1280px viewport at 400%.
- 320px wide viewport: content reflows; no clipped buttons.
- Windows High Contrast / forced-colours mode: borders, focus and icons remain visible.
- Check colour pairs again if design tokens change.
- Enable **Reduce motion** and confirm nothing animates.

### 5. Content

- Every meaningful image has useful alt text; decorative images are ignored.
- Link text makes sense out of context (no bare “click here”).
- Headings are in order (no skipped levels for styling).
- Error messages say what to do, not just “invalid”.

## Test record

| Date | Auditor | Tool / method | Scope | Result | Issues logged |
|---|---|---|---|---|---|
| | | axe + Lighthouse | Public + staff + field | | |
| | | Keyboard only | Core tasks | | |
| | | NVDA / VoiceOver | Core tasks | | |
| | | 200% / 400% zoom, 320px | All templates | | |

## Definition of done

- No serious or critical axe/Lighthouse findings on the templates above.
- All core tasks can be completed with the keyboard alone.
- Screen-reader users can complete the inquiry form and staff sign-in.
- 400% zoom and 320px reflow work without loss of content or function.
- Known exceptions are documented, justified and accepted by SRCA.

Link this record from [handoff.md](handoff.md#open-items-before-sign-off).
