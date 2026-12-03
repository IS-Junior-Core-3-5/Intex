# API reference

The application has two JSON surfaces: the **field sync API** used by the installable PWA and the
Android app, and the **public impact-map API** used by the Leaflet map. Everything else is
server-rendered HTML.

**Source revision:** `5e87637` (`main`) · **Last reviewed:** 2 December 2026

Related: [developer guide](developer-guide.md) · [data dictionary](data-dictionary.md) ·
[offline sync notes](developer-guide.md#8-offline-field-sync)

## Conventions

| Item | Detail |
|---|---|
| Base URL | `https://<host>/api/field` and `https://<host>/api/impact-map` |
| Format | JSON in, JSON out (`Content-Type: application/json`) |
| Auth | Session cookie from `/api/field/login` + `/api/field/verify` |
| CSRF | `/api/field/*` is exempt; the cookie is `SameSite=Lax` and the API is same-origin |
| Body limit | 6 MB JSON (photos arrive as base64) |
| Error shape | `{ "error": "snake_case_code" }` |
| Rate limit | Sign-in and verify: 10 requests / 15 min / IP. Rate-limited responses are `429` |

The Android app shares the same server session, role checks and audit log as the browser field app.
It does not get a separate token system.

## Field sync API

### Sign-in flow

Two steps, exactly like the staff website:

1. `POST /api/field/login` with email and password → `202` and a one-time code is sent.
2. `POST /api/field/verify` with the code → the session is regenerated and signed in.

Locally (no SMTP/Twilio configured) the response includes `dev_code` so the code can be read from the
response. **This never happens in production.**

#### `POST /api/field/login`

```json
{ "email": "field@srca.org", "password": "ChangeMe!2026" }
```

`202 Accepted`:

```json
{ "mfa_required": true, "sent_to": "g***@srca.org" }
```

With no mail/SMS provider in development, also `"dev_code": "123456"`.

| Status | `error` | Meaning |
|---|---|---|
| `401` | `invalid_credentials` | Wrong email or password |
| `403` | `account_inactive` | Account exists but is turned off |
| `403` | `account_pending` | Self sign-up not yet approved |
| `403` | `unsupported_account_role` | Role is not `admin` or `editor` |
| `429` | `too_many_attempts` | Sign-in rate limit hit |
| `503` | `code_not_sent` | Neither email nor SMS could be sent |

#### `POST /api/field/verify`

```json
{ "code": "123456" }
```

`200 OK`:

```json
{ "user": { "user_id": 3, "full_name": "Grace Tanaboe", "email": "field@srca.org", "role": "editor" } }
```

| Status | `error` | Meaning |
|---|---|---|
| `401` | `code_request_expired` | No pending code, or it was requested more than 15 minutes ago |
| `401` | `code_wrong` | Incorrect code; one try used |
| `401` | `code_expired` | Code expired (10 minutes) or was already used |
| `401` | `code_locked` | Five wrong tries; request a new code |
| `429` | `too_many_attempts` | Code-check rate limit hit |

#### `GET /api/field/me`

Returns the signed-in user, or `401 { "error": "signed_out" }`.

```json
{ "user": { "user_id": 3, "full_name": "Grace Tanaboe", "email": "field@srca.org", "role": "editor" } }
```

#### `POST /api/field/logout`

Destroys the session and returns `{ "ok": true }`. Safe to call when already signed out.

After `/verify`, every other `/api/field/*` route requires a session with role `admin` or `editor`.
`401 signed_out` or `403 unsupported_account_role` otherwise.

### `GET /api/field/projects`

Active projects the field worker can record against, ordered by province then name. No query
parameters.

```json
[
  { "id": 4, "name": "Honiara water station", "pillar": "basic-needs", "province": "Guadalcanal" }
]
```

### `POST /api/field/entries`

Creates or edits one entry, with optional metrics and one consent record. Entries are sent one at a
time so a large backlog can resume entry by entry.

#### Request body

| Field | Type | Required | Notes |
|---|---|---|---|
| `client_uuid` | UUID string | Yes | Generated on the phone. The idempotency key |
| `project_id` | integer or numeric string | Yes | Must exist; inactive projects are still accepted if the row exists |
| `entry_type` | string | Yes | `visit`, `people served`, `business metrics`, `story` |
| `entry_date` | `YYYY-MM-DD` | Yes | Must be a real calendar date |
| `latitude` | number | No | −90 to 90; **negative values are valid** |
| `longitude` | number | No | −180 to 180 |
| `note` | string | No | Truncated to 2,000 characters |
| `metrics` | object | No | See below; only non-null values are stored |
| `consent` | object | No | `{ person_name, is_minor, guardian_name }` |
| `consent_id` | integer | No | Reuse an existing consent on an edit |
| `base_version` | integer | For edits | The `version` the phone last saw |

`metrics` fields: `people_served` (int), `employees` (int), `hours_worked` (1 decimal),
`monthly_revenue` (2 decimals). All must be ≥ 0 and within the database column limits.

#### First upload

```json
{
  "client_uuid": "6f1c2d3e-4a5b-4c6d-8e7f-901234567890",
  "project_id": 4,
  "entry_type": "people served",
  "entry_date": "2026-11-28",
  "latitude": -9.4333,
  "longitude": 159.95,
  "note": "Water point servicing 42 households",
  "metrics": { "people_served": 210 }
}
```

`200 OK`:

```json
{ "entry_id": 87, "status": "created", "consent_id": null, "version": 1 }
```

Re-sending the **same** `client_uuid` without `base_version` is safe and returns
`"status": "already_saved"` with the existing id and version.

#### Edit

Send the same `client_uuid`, the new values, and `base_version` equal to the version the phone last
saw.

- **Match** → entry is updated, `version` increments, `review_status` goes back to `pending`, and
  the response is `"status": "updated"`.
- **Mismatch** (office changed it first) → the phone's version is stored as a separate entry with
  `conflict_of` pointing at the original. Response is `"status": "conflict"`. A retried conflict
  upload returns `"repeat": true` instead of duplicating.
- **Same content re-sent** → `"already_saved"`.

#### Responses

| Status | `error` | Meaning |
|---|---|---|
| `200` | — | `created`, `updated`, `already_saved`, or `conflict` |
| `401` | `signed_out` | No session |
| `403` | `unsupported_account_role` | Signed in with a role that cannot record |
| `422` | `invalid_entry` | Bad/missing UUID, type, or date |
| `422` | `invalid_project` | Unknown or non-numeric project |
| `422` | `metric_out_of_range` | A metric exceeds the column limit |
| `422` | `guardian_required` | `is_minor: true` without `guardian_name` |
| `429` | `too_many_attempts` | Rate limit (shared with sign-in) |

### `GET /api/field/entries/:uuid`

Returns the current server version before an edit. Only the recorder or an admin may read it.

```json
{ "entry_id": 87, "version": 3 }
```

| Status | `error` | Meaning |
|---|---|---|
| `404` | `not_found` | No entry with that client UUID |
| `403` | `forbidden` | Signed in, but not the recorder and not an admin |
| `422` | `invalid_entry` | Not a UUID |

### `POST /api/field/photos`

Uploads one photo, already resized on the phone. Photos are sent after their entry and can resume
one at a time.

| Field | Type | Required | Notes |
|---|---|---|---|
| `client_uuid` | UUID | Yes | Photo idempotency key |
| `entry_uuid` | UUID | Yes | Must already have been synced |
| `data` | string | Yes | `data:image/jpeg;base64,...` (also `webp`, `png`) |
| `consent_id` | integer | No | One consent |
| `consent_ids` | integer[] | No | Everyone shown; unknown ids are dropped |
| `caption` | string | No | Truncated to 300 characters |

`200 OK`: `{ "status": "saved" }`. Re-sending the same `client_uuid` is ignored, never duplicated.

| Status | `error` | Meaning |
|---|---|---|
| `409` | `entry_not_synced_yet` | Upload the entry before its photos |
| `413` | `image_too_large` | More than 1.5 MB decoded |
| `422` | `invalid_photo` | Bad UUIDs |
| `422` | `bad_image` | Not a JPEG/WebP/PNG data URL |

A photo becomes public only when its entry is approved **and** it has at least one consent **and**
none of those consents is withdrawn.

## Public API

### `GET /api/impact-map`

GeoJSON `FeatureCollection` for the impact map. No authentication. `Cache-Control: no-store`.

| Query | Values | Notes |
|---|---|---|
| `pillar` | `education`, `basic-needs`, `jobs` | Optional filter. Any other value → `400 { "error": "invalid_pillar" }` |

Each feature is a project point:

```json
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "id": 4,
      "geometry": { "type": "Point", "coordinates": [159.95, -9.4333] },
      "properties": {
        "name": "Honiara water station",
        "pillar": "basic-needs",
        "province": "Guadalcanal",
        "summary": "Clean water for 42 households",
        "lastReport": "2026-11-28",
        "peopleServed": 210,
        "employees": null,
        "photo": { "url": "/photos/12", "caption": "Water point" },
        "businessUrl": null
      }
    }
  ]
}
```

`coordinates` are `[longitude, latitude]`, per GeoJSON.

### `GET /photos/:id`

Serves a photo only while the entry is approved **and** consent is active. Returns `404` otherwise.
`Cache-Control: no-store` so a withdrawal takes effect immediately.

| Status | Meaning |
|---|---|
| `200` | Image bytes with the stored MIME type |
| `404` | Not approved, no consent, consent withdrawn, or no such photo |

## Staff-only endpoints

These are part of the HTML admin app, not the JSON API, but are useful to know when automating or
troubleshooting.

| Method | Path | Role | Purpose |
|---|---|---|---|
| GET | `/admin/export.csv` | admin | Export contacts. Audited. Formula prefixes (`= + - @`) are escaped |
| GET | `/admin/photos/:id` | staff | View any photo, including pending/unconsented ones |
| POST | `/admin/photos/:id/caption` | editor | Save a caption and return to the review queue |

`/admin/export.csv` writes an `export` action to `audit_log` with the row count.

## Quick test commands

```bash
# Public map
curl -s https://<host>/api/impact-map | head -c 400

# Field sign-in (replace host and credentials)
curl -s -c /tmp/srca.cookies -H 'Content-Type: application/json' \
  -d '{"email":"field@srca.org","password":"..."}' \
  https://<host>/api/field/login

# Then verify with the code that arrives
curl -s -b /tmp/srca.cookies -c /tmp/srca.cookies -H 'Content-Type: application/json' \
  -d '{"code":"123456"}' https://<host>/api/field/verify

# Projects while signed in
curl -s -b /tmp/srca.cookies https://<host>/api/field/projects
```

For a local run, use `http://localhost:8080` and read the code from the login response or the server
log.
