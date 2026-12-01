# SRCA system architecture

Source: `IS-Junior-Core-3-5/Intex` at `origin/main` (`0723d17`, 30 Nov 2026).
The AWS layout is the target deployment described in `README.md`; the app is not deployed yet. For logical data movement, see [the data flow diagram](srca-dfd.md).

```mermaid
flowchart TB
  subgraph Users["Users"]
    PV["Public visitors<br/>desktop / mobile"]
    ST["SRCA staff<br/>browser → /admin"]
    FS["Field staff<br/>installable PWA → /field<br/>service worker + IndexedDB outbox"]
  end

  subgraph AWS["AWS target deployment"]
    EDGE["Route 53 → ACM TLS<br/>Application Load Balancer<br/>HTTPS listener · /health"]

    subgraph EB["Elastic Beanstalk · Node.js 20 · Express 5"]
      MW["Middleware<br/>helmet · compression · sessions · CSRF · HTTPS redirect"]
      PUB["routes/public.js<br/>public pages · inquiry form · stories"]
      ADM["routes/admin.js<br/>requireStaff · roles · CRM · audit · CSV export"]
      FLD["routes/field.js<br/>PWA shell, staff only"]
      API["routes/field-api.js<br/>idempotent UUID sync + photo upload"]
      SVC["src/<br/>auth.js · helpers.js · ai.js<br/>services.js · db.js"]
      VIEW["EJS views + /public assets<br/>site.css · site.js · field.js · sw.js"]
      SESS["connect-pg-simple<br/>session store"]
    end

    RDS[("Amazon RDS PostgreSQL<br/>contacts · inquiries · inquiry_pillars<br/>projects · field_entries · entry_metrics<br/>photos (BYTEA) · consents · stories<br/>staff_users · audit_log · sessions<br/>views: public_results, business_latest")]
    SEC["AWS Secrets Manager"]
  end

  SES["Amazon SES (SMTP)<br/>auto-replies + owner email"]
  MET["Open-Meteo API<br/>field weather · 30-min cache"]
  AI["Anthropic Claude API<br/>optional · rule-based fallback"]
  LOCAL["Local dev fallback<br/>PGlite in-memory PostgreSQL<br/>schema.sql + seed.sql"]

  PV -->|HTTPS| EDGE
  ST -->|HTTPS| EDGE
  FS -->|HTTPS sync| EDGE

  EDGE --> MW
  MW --> PUB
  MW --> ADM
  MW --> FLD
  MW --> API

  PUB --> SVC
  ADM --> SVC
  FLD --> SVC
  API --> SVC

  SVC --> VIEW
  SVC --> SESS
  SVC -->|SQL over TLS| RDS
  SESS -->|sessions| RDS

  SVC -->|SMTP| SES
  SVC -->|HTTPS JSON| MET
  SVC -.->|optional| AI
  SEC -.->|environment secrets| SVC
  RDS -.->|when RDS_* is unset| LOCAL
```

## Key points

- **One Express app, three surfaces:** public pages, staff admin, and the offline field PWA are all served by `index.js`; route modules are mounted at `/`, `/admin`, `/field`, and `/api/field`.
- **Access control:** every admin route is behind `router.use(requireStaff)`, which requires an email and password session. Roles are `viewer`, `editor`, and `admin`; writes are checked server-side.
- **Public results are derived data:** `public_results` and `business_latest` are SQL views over `field_entries` where `review_status = 'approved'`. Public stories and photos also require a live consent record.
- **Offline-first field app:** the service worker caches the shell; writes go to IndexedDB with client-generated UUIDs. The sync API treats repeated UUIDs as idempotent and stores conflicting edits as linked records for staff review.
- **Audit integrity:** `audit_log` is append-only for the application role (`db/roles.sql` revokes `UPDATE` and `DELETE`).
- **External calls:** Open-Meteo is a required, keyless API used on the staff dashboard and degrades to “Weather unavailable”; Anthropic is optional and falls back to keyword rules. SES only sends when SMTP settings exist.
- **Local development:** with no `RDS_*` variables, `src/db.js` runs PGlite in memory and loads `db/schema.sql` + `db/seed.sql`; no cloud services are needed.

## Files

- `srca-architecture.svg` — standalone vector diagram.
- `srca-architecture.png` — raster export (1500 × 1000).
- `srca-architecture.mmd` — Mermaid source only.
