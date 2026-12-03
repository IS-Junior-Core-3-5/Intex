# SRCA Field — native Android app

Offline-first field app for Solomon Rise & Care Association staff. This is the native
companion to the web field app in `public/js/field.js`; both talk to the same
`/api/field` sync API and write to the same database.

**Status:** working offline vertical slice (login → record → encrypted outbox → sync).
It compiles, unit tests pass, and lint reports 0 errors. It has not yet been through a
two-device conflict test or a full accessibility audit (see *Not built yet*).

---

## What works today

| Area | Behaviour |
| --- | --- |
| Sign in | Staff email + password, then the 6-digit code the office sends. Same roles, session and audit log as the staff site. **Forgot your password?** and **Request an account** open the matching staff-site pages in the phone's browser, so the emailed reset link and admin approval work exactly as on the web. |
| Offline open | The signed-in user is cached, so the app opens with no signal. |
| Projects | Cached in Room after the first online refresh, then refreshed at most every 12 hours, so the picker works offline without re-downloading. |
| Entries | Project visit, people served, business numbers, story — same four types and payloads as the web app. |
| Editing | Use **Edit this entry** on any waiting record to change its fields or add photos. Sent records are read-only for now; editing after the office receives them can be added later. |
| GPS | One high-accuracy fix at the start of each entry. Failure is non-blocking. |
| Photos | System camera or gallery, downscaled to 1280 px / WebP 65 on the phone. JPEG is the fallback on devices that cannot encode WebP. |
| Consent | Person name, minor flag and guardian name; a story cannot be saved without a consent name. |
| Local storage | Room over SQLCipher. Entry bytes and photo bytes are encrypted at rest. |
| Sync | WorkManager every 15 min plus manual **Send now**. Only one sync runs at a time. Client UUIDs make retries idempotent. |
| Status | `saved` → `sending` → `sent`, with `error` for a rejected item. |
| Design | Matches `public/css/site.css`: ocean blue `#01407F`, ink `#12344A`, light blue `#DDF2FB`, hibiscus gold `#F8B70B`, and the self-hosted Archivo font. |

## Not built yet (next sprints)

These are in the PRD's field-app section but deliberately out of this slice:

- Pull cursor and server-side changes (the app currently only pushes).
- Field-level last-write-wins and the two-device conflict **UI**. Edits now send the
  server version they started from (`base_version`), so the server keeps both copies when
  two people change the same entry; staff resolve the conflict on the web review page.
- Offline delete and tombstones.
- Storage warnings at 80 % and a hard record-count limit.
- Remote wipe on session revocation. Sign-out keeps unsent entries (encrypted) so they
  can be sent after signing back in.
- A Play Store release build, signing config, and the SQLCipher 16 KB page-size upgrade.
- Full WCAG 2.2 AA audit on Compose semantics.

---

## Build and run

Requirements: JDK 17, Android SDK 34 (build-tools 34.0.0), Gradle 8.9 (wrapper included).

```bash
cd android

# Point Gradle at the SDK on this machine.
echo "sdk.dir=$HOME/android-build/sdk" > local.properties

export JAVA_HOME=$HOME/android-build/jdk17
export ANDROID_HOME=$HOME/android-build/sdk

./gradlew :app:assembleDebug
./gradlew :app:testDebugUnitTest
./gradlew :app:lintDebug
./gradlew :app:connectedDebugAndroidTest   # needs a running emulator/phone
```

APK: `android/app/build/outputs/apk/debug/app-debug.apk`

```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

The debug build defaults to `http://10.0.2.2:8080`, which is the emulator's route to the
Express app running on the laptop. A physical phone needs the laptop's LAN address, or use
the deployed site. Change it on the sign-in screen under **Change server address**, or edit
`DEFAULT_SERVER_URL` in `app/build.gradle.kts`. Cleartext HTTP is enabled **only** in the
debug manifest; release builds require HTTPS.

The UI uses the same design tokens and Archivo font as the website. The three TTF files in
`app/src/main/res/font/` are generated from the WOFF2 files in `public/fonts/` (OFL licence
copied into `app/src/main/assets/licenses/`). To refresh them, decompress each WOFF2 to TTF
with `fontTools` (`pip install fonttools brotli`) and keep the `archivo_regular`,
`archivo_semibold` and `archivo_extrabold` names.

The launcher icon is the site favicon — the blue-and-gold SR&C mark on paper white — built
as an adaptive icon (`res/mipmap-anydpi-v26/`) from `public/img/scra-logo.svg`. The PNG
layers under `res/mipmap-*dpi/` are pre-rendered; if the brand mark changes, rebuild them at
108dp foreground and 48dp legacy sizes, keeping the mark inside the adaptive safe zone.

Demo staff account: `field@srca.org` / `ChangeMe!2026` (editor, can record).

### First run

1. Start the web app (`npm start` in the repo root) and sign in with signal.
2. Open the app, sign in, and let the project list load.
3. Turn on airplane mode and record entries. They show **Saved on phone**.
4. Turn signal back on; the periodic worker or **Send now** clears the queue.

---

## Server endpoint added for this app

`routes/field-api.js` gained three JSON routes before the existing auth guard:

| Route | Purpose |
| --- | --- |
| `POST /api/field/login` | `{ email, password }` → `202 { mfa_required, sent_to }`, sends a 6-digit code. Rate limited to 10 attempts / 15 min. |
| `POST /api/field/verify` | `{ code }` → `{ user }`, sets the same session cookie. The code is tied to the login cookie. |
| `GET /api/field/me` | `200 { user }` or `401 { error: "signed_out" }`. |
| `POST /api/field/logout` | Destroys the server session. |

`GET /api/field/projects` now also returns `pillar` and `province`, which the picker needs.
`GET /api/field/entries/:uuid` returns the server `version` so the phone can edit an entry
it synced earlier without overwriting an office change.
CSRF is already exempt for `/api/field` in `src/helpers.js`; the cookie is `httpOnly` and the
app never reads it. Staff access is enforced server-side.

Existing routes used unchanged: `POST /api/field/entries`, `POST /api/field/photos`.

---

## Code map

```
android/
  app/src/main/java/org/srca/field/
    FieldApp.kt              Application: loads SQLCipher, builds AppContainer, schedules sync
    MainActivity.kt          Compose NavHost: login → home → entry wizard
    AppContainer.kt          Manual DI (session, OkHttp, Room, repository, sync, network, GPS)
    data/
      SessionStore.kt        EncryptedSharedPreferences: server URL, cached user, cookies
      PersistentCookieJar.kt OkHttp cookie jar persisted in SessionStore
      EntryRepository.kt     Writes entry + photos to Room before the UI says "saved"
      SyncEngine.kt          Push outbox in order, upload photos, map server errors
      SyncWorker.kt          WorkManager periodic/manual jobs
      local/                 Room entities/DAO, SQLCipher database, Keystore passphrase
      remote/FieldApi.kt     JSON client and serializable payloads
    ui/
      theme/Theme.kt         Website colour, type and shape tokens as a Material3 theme
      login/                 Sign-in screen + ViewModel
      home/                  Outbox, status chip, four entry tiles
      entry/                 4-step wizard: where → numbers → photos/consent → note
    util/
      ImageUtils.kt          EXIF rotation + 1280 px WebP encode (JPEG fallback)
      LocationProvider.kt    Fused location, one fix per entry
      NetworkMonitor.kt      Live online/offline flag
  app/src/test/              Wire-contract tests for the JSON payload
  app/src/androidTest/       Device tests: WebP encoding, DB migration, real sync payloads
```

### Sync rules enforced in code

- IDs are generated on the phone (`UUID.randomUUID()`), so a retry after a dropped
  connection is recognised by the server and never duplicates.
- The UI shows **Saved on phone** only after Room commits the entry and its photos.
- Photo bytes are cleared only after the server confirms that photo.
- If a photo fails, the entry stays queued and the next sync retries just the photos.
- A `401` stops the run and asks the user to sign in again; nothing is discarded.
- Foreground refresh, **Send now** and the periodic job share one mutex, so a weak link
  cannot upload the same photo twice.
- An empty project cache always fetches; otherwise the list is reused for 12 hours.
  **Refresh project list** on the picker forces a download when an admin has just
  added or retired a project.

### Data use on a weak connection

- Entry JSON is roughly 0.6 KB per record. Photos dominate, so they are downscaled and
  encoded as WebP 65: a typical 1280 px photo is about 140 KB instead of about 210 KB as
  JPEG 70, before the 33 % base64 overhead required by `POST /api/field/photos`.
- The existing `data:image/...;base64` contract is unchanged, so the current production
  server accepts the smaller WebP uploads without a deploy.
- Timeouts are 20 s connect / 60 s read / 60 s write / 120 s call, so a healthy upload on a
  slow link is not cut off, while a dead connection still fails before the sync job ends.
- Sync exits before making any request when the outbox is empty.

### Storage and security

- Room database passphrase: 32 random bytes in Keystore-backed `EncryptedSharedPreferences`.
- Session cookie and cached user: same encrypted store.
- `android:allowBackup="false"` plus explicit data-extraction exclusions, so field data is
  not copied into cloud backups or device transfers.
- No PII is written to logs.

---

## Version pins

The toolchain on the INTEX machine is Android SDK 34 / Gradle 8.9 / JDK 17, so the project
is pinned to AGP 8.5.2, Kotlin 1.9.24 and Compose compiler 1.5.14. Lint reports newer
library versions are available; upgrade them together (and raise `compileSdk`) in a
dedicated PR, not piecemeal.

`androidx.security:security-crypto:1.1.0-alpha06` is used because 1.0.0 does not contain
`MasterKey`. Move to `1.1.0` stable once `compileSdk` supports it.
