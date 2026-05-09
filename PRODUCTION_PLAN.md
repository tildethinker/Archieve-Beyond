# Photo Book Platform — Production Architecture & Build Plan

**Version:** 1.0 · **Stack:** React + TypeScript (PWA) · Bun + Hono · Shopify (headless) · Postgres · R2 · **Timeline:** 3 weeks · **Team:** 2 people

---

## 1. Executive Summary

The platform is a mobile-first PWA that lets users build physical photo books from photos uploaded directly or ingested via WhatsApp, arrange them on AI-narrated double-page spreads, and order printed copies through a headless Shopify checkout. Every printed page carries a QR code linking to a digital flip-book preview.

Users can sign in with **phone OTP, email magic link, or Google** — any combination. A single user account can hold multiple verified identities, so the same person can log in any way and land at the same library, books, and order history.

The system is split into **two backends with a clean domain boundary**:

| | Bun core backend | Shopify storefront |
|---|---|---|
| **Owns** | Photo and book domain | Commerce domain |
| **Stores** | Photos, book project state, AI narratives, PDFs, QR mappings | Customers, products, carts, orders, payments, shipping |
| **Why here** | Custom domain logic, image processing, AI calls, PDF rendering | Built-in PCI checkout, tax, shipping rates, fraud, refunds, fulfillment |

The two systems are bridged by a Shopify customer record (one per phone number) and a `book_project_id` metafield attached to cart line items. When `orders/paid` fires, Bun finalizes the print-ready PDF and hands it to a print-on-demand provider.

---

## 2. Domain Boundary

A bright line between the two backends prevents either from drifting into the other's responsibilities. Every feature sits on exactly one side.

### 2.1 Bun core backend (Hono)

| Capability | Notes |
|---|---|
| Phone OTP issue & verify | Twilio Verify API; 6-digit codes, 5-min TTL |
| Email magic link issue & verify | Signed token (15-min TTL) sent via Resend or Postmark |
| Google sign-in verification | Verifies Google ID token against Google JWKs server-side |
| Identity linking | One user can hold multiple verified identities (phone, email, google); links by verified email or by current session |
| JWT session issuance | 15-min access + 30-day refresh tokens — same session model regardless of which method signed the user in |
| Photo upload (presigned URLs) | Direct browser → R2; backend never proxies bytes |
| Image processing | `sharp` — resize, format, EXIF strip on upload |
| WhatsApp webhook handler | Signature verified, media downloaded, photos linked by phone |
| Book project CRUD | Spreads, photo placements, layouts, templates, narratives |
| AI narrative generation | Claude Haiku vision call per spread, response cached by photo-set hash |
| QR code generation | One unique short-URL per page, redirects to flip-book route |
| Flip-book preview | Server-rendered HTML page or static SPA route per book |
| PDF generation | `react-pdf` server-side, print-ready dimensions, embedded QR codes |
| Shopify customer sync | Create/update Shopify customer on first sign-in; populate phone and/or email depending on which identities the user has verified |
| Cart line item creation | Builds Storefront `cartCreate` mutation with `book_project_id` attribute |
| Order fulfillment trigger | Receives `orders/paid` webhook, finalizes PDF, calls POD API |

### 2.2 Shopify storefront (headless)

| Capability | Mechanism |
|---|---|
| Customer accounts | Shopify Customer API; phone is the canonical identifier |
| Product catalog | Book SKUs as products; size/page-count/paper-type as variants |
| Cart | Storefront API `cart` object |
| Checkout | Shopify-hosted checkout (redirect) — fastest path to PCI compliance |
| Payments | Shopify Payments + alternative methods |
| Tax & shipping rates | Configured in Shopify admin per region |
| Order management | Shopify orders, draft orders, refunds |
| Shipping label & tracking | Carrier accounts via Shopify Shipping or POD provider |
| Webhooks | `orders/paid`, `fulfillments/update`, `customers/update` → Bun |

### 2.3 What lives nowhere

These are explicitly out of scope for v1 and should not be built into either side:
- Custom discount logic (use Shopify discount codes)
- Multi-currency (Shopify Markets, deferred)
- Loyalty / referrals
- Custom email flows beyond Shopify's defaults
- Admin dashboard (use Shopify admin for orders, separate tool for content moderation if needed)

---

## 3. Bun Core Backend

### 3.1 Folder structure

```
core/
├── src/
│   ├── routes/
│   │   ├── auth.ts          # phone OTP, email magic link, Google, refresh, link, /me
│   │   ├── photos.ts        # POST /photos/upload-url, GET /photos
│   │   ├── books.ts         # CRUD /books/:id, /books/:id/spreads
│   │   ├── narrative.ts     # POST /books/:id/spreads/:n/narrative
│   │   ├── cart.ts          # POST /cart/from-book/:id
│   │   ├── flipbook.ts      # GET /flipbook/:bookId, /qr/:shortcode
│   │   └── webhooks/
│   │       ├── shopify.ts   # POST /webhooks/shopify/orders-paid
│   │       └── whatsapp.ts  # POST /webhooks/whatsapp
│   ├── services/
│   │   ├── shopify.ts       # Storefront + Admin API clients
│   │   ├── claude.ts        # Anthropic SDK wrapper, response cache
│   │   ├── twilio.ts        # OTP send/verify
│   │   ├── google.ts        # Google ID token verification (JWKs cache)
│   │   ├── email.ts         # Magic link send + token sign/verify
│   │   ├── r2.ts            # Presigned URL generation, object ops
│   │   ├── pdf.ts           # react-pdf book renderer
│   │   ├── qr.ts            # QR generation + shortcode mapping
│   │   └── jobs.ts          # Background job queue (BullMQ or pg-boss)
│   ├── db/
│   │   ├── schema.ts        # Drizzle schema
│   │   └── client.ts
│   ├── middleware/
│   │   ├── auth.ts          # JWT verification
│   │   ├── rate-limit.ts    # Per-route rate limiting
│   │   └── webhook-verify.ts # HMAC signature verification
│   ├── lib/
│   │   ├── errors.ts        # Typed error responses
│   │   ├── logger.ts        # Pino structured logging
│   │   └── config.ts        # Env validation (zod)
│   └── index.ts             # Hono app entry
├── tests/
├── Dockerfile
├── package.json
└── tsconfig.json
```

### 3.2 Tech stack

| Concern | Choice | Why |
|---|---|---|
| Runtime | Bun 1.x | Fast cold start, native TS, built-in test runner |
| HTTP framework | Hono | Lightweight, edge-ready, excellent TS types |
| ORM | Drizzle | Type-safe SQL, no migration hell, Bun-native |
| Database | Postgres (Neon or Supabase) | Managed, branchable, pgvector-ready if needed later |
| Job queue | `pg-boss` (Postgres-backed) | One less service to run; sufficient for our throughput |
| Validation | Zod | Same schemas client + server |
| Logging | Pino | Fast JSON logger, plays well with log aggregators |
| Error tracking | Sentry | Client + server sourcemaps, alerts |
| PDF rendering | `@react-pdf/renderer` | Predictable layout, runs server-side, no headless browser |
| Image processing | `sharp` | Industry standard, fast, EXIF support |
| QR | `qrcode` (npm) | Generate PNG/SVG, embed in PDF |

### 3.3 Core API surface

All authenticated routes require `Authorization: Bearer <jwt>`.

| Method | Route | Purpose |
|---|---|---|
| `POST` | `/auth/otp/send` | Body `{ phone }`. Triggers Twilio Verify. Rate-limited per phone. |
| `POST` | `/auth/otp/verify` | Body `{ phone, code }`. Returns session. Creates/links phone identity. |
| `POST` | `/auth/email/send` | Body `{ email }`. Sends magic link. Rate-limited per email. |
| `GET` | `/auth/email/verify` | Query `?token=...`. Verifies signed magic-link token, returns session. |
| `POST` | `/auth/google` | Body `{ idToken }`. Verifies Google ID token against Google JWKs, returns session. |
| `POST` | `/auth/link/start` | Authenticated. Initiates linking a new identity (phone/email/google) to current user. |
| `POST` | `/auth/link/confirm` | Authenticated. Completes the link with proof from the chosen provider. |
| `POST` | `/auth/refresh` | Body `{ refreshToken }`. |
| `POST` | `/auth/logout` | Revokes refresh token. |
| `GET` | `/me` | Returns current user + all linked identities (for "Account" screen). |
| `POST` | `/photos/upload-url` | Body `{ filename, mimeType, sizeBytes }`. Returns presigned PUT URL + photo ID. |
| `POST` | `/photos/:id/finalize` | Called after upload completes; triggers thumbnail + EXIF strip job. |
| `GET` | `/photos` | List photos for current user. Paginated. |
| `POST` | `/books` | Create new book project. Body `{ variantId, title? }`. |
| `GET` | `/books/:id` | Returns full book state including spreads. |
| `PATCH` | `/books/:id/spreads/:n` | Update spread layout, photo placements. |
| `POST` | `/books/:id/spreads/:n/narrative` | Generate AI narrative for a spread. Body `{ regenerate?: boolean }`. |
| `POST` | `/cart/from-book/:id` | Validates book is complete, creates Shopify cart, returns checkout URL. |
| `GET` | `/flipbook/:bookId` | Public flip-book preview (auth only if book is private). |
| `GET` | `/qr/:shortcode` | Redirects to `/flipbook/:bookId?page=N`. |
| `POST` | `/webhooks/shopify/orders-paid` | HMAC-verified. Enqueues `finalize-pdf` job. |
| `POST` | `/webhooks/whatsapp` | Signature-verified. Downloads media, links to user by phone. |
| `GET` | `/health` | Liveness + dependency checks. Used by uptime monitor. |

---

## 4. Shopify Storefront Setup

### 4.1 One-time admin configuration

1. Create Shopify development store (or production store when ready)
2. Enable headless / Storefront API access; generate Storefront access token
3. Create custom app with Admin API scopes: `read_customers`, `write_customers`, `read_orders`, `read_fulfillments`, `write_fulfillments`
4. Create webhook subscriptions: `orders/paid`, `orders/cancelled`, `fulfillments/update`
5. Configure shipping zones, tax regions, payment providers
6. Configure customer accounts: enable phone-based, optionally disable email login if phone is canonical

### 4.2 Catalog model

| Entity | Fields |
|---|---|
| Product | "Photo book — softcover", "Photo book — hardcover" |
| Variants per product | size (`S/M/L`), page count (`20/40/60`), paper (`matte/glossy`) |
| Product metafields | `book.template_set` (which templates apply), `book.bleed_mm`, `book.dpi` |

### 4.3 Custom metafields

| Owner | Namespace.key | Type | Used by |
|---|---|---|---|
| `customer` | `bookapp.phone_verified` | `boolean` | Bun, on OTP verify |
| `customer` | `bookapp.user_id` | `single_line_text` | Bun internal user ID, for fast lookup |
| `cart line item` | `bookapp.book_project_id` | `single_line_text` | Carries from cart through to order |
| `order` | `bookapp.book_project_id` | `single_line_text` | Set by line-item attribute; read on fulfillment |
| `order` | `bookapp.pdf_url` | `single_line_text` | Set by Bun after PDF generation; visible in admin |

### 4.4 Customer sync

On first OTP verify in Bun:
1. Search Shopify by phone via Admin API
2. If found, store `shopify_customer_id` in our `users` table
3. If not found, create Shopify customer with phone + metafield `bookapp.user_id`
4. Issue our JWT carrying both our user ID and Shopify customer ID

---

## 5. Data Architecture

### 5.1 Postgres schema (Drizzle)

```
users
  id              uuid PK
  display_name    text
  shopify_customer_id  text UNIQUE
  primary_email   text          -- denormalized from identities for fast Shopify search
  primary_phone   text          -- denormalized from identities for WhatsApp matching
  created_at      timestamptz
  last_seen_at    timestamptz

identities
  id              uuid PK
  user_id         uuid FK -> users
  provider        enum('phone','email','google')
  subject         text NOT NULL  -- phone E.164, lowercased email, or Google `sub` claim
  verified_at     timestamptz NOT NULL
  email           text NULL      -- when provider='google', the email claim from Google
  created_at      timestamptz
  UNIQUE(provider, subject)
  -- A user has 1..N identities; an identity belongs to exactly one user.
  -- Linking rule: a verified email matches across providers (see §6.4).

magic_link_tokens
  id              uuid PK
  email           text NOT NULL
  token_hash      text NOT NULL  -- store hash, not the token itself
  expires_at      timestamptz NOT NULL
  consumed_at     timestamptz NULL  -- single-use
  ip              inet
  created_at      timestamptz

photos
  id              uuid PK
  user_id         uuid FK -> users
  source          enum('upload','whatsapp')
  r2_key          text NOT NULL          -- e.g. users/<uid>/photos/<id>.jpg
  thumb_r2_key    text
  width           int
  height          int
  size_bytes      int
  mime_type       text
  created_at      timestamptz
  -- EXIF stripped before storage; no GPS retained

book_projects
  id              uuid PK
  user_id         uuid FK -> users
  shopify_variant_id  text NOT NULL
  title           text
  status          enum('draft','submitted','paid','printing','shipped','delivered','cancelled')
  spread_count    int NOT NULL
  cover_photo_id  uuid FK -> photos NULL
  shopify_order_id text NULL
  pdf_r2_key      text NULL
  created_at      timestamptz
  updated_at      timestamptz

spreads
  id              uuid PK
  book_id         uuid FK -> book_projects
  index           int NOT NULL  -- 0..N
  template_key    text NOT NULL  -- e.g. 'two-up-portrait'
  layout_json     jsonb NOT NULL  -- photo placements, crop, rotation
  narrative_text  text
  narrative_model text  -- which model+prompt-version produced it
  narrative_cached_at timestamptz
  UNIQUE(book_id, index)

qr_codes
  shortcode       text PK  -- 8-char URL-safe
  book_id         uuid FK -> book_projects
  page_index      int NOT NULL
  scan_count      int DEFAULT 0
  created_at      timestamptz

auth_attempts
  identifier      text NOT NULL  -- phone, email, or google sub being attempted
  provider        text NOT NULL
  attempted_at    timestamptz
  succeeded       boolean
  ip              inet
  -- Used for rate limiting and abuse detection across all auth methods
```

### 5.2 Object storage layout (R2)

```
r2://<bucket>/
  users/<userId>/photos/<photoId>.jpg          # full-size original (post-EXIF-strip)
  users/<userId>/photos/<photoId>_thumb.jpg    # 400px thumb
  books/<bookId>/preview.jpg                   # cover preview
  books/<bookId>/print.pdf                     # final print-ready PDF
```

R2 has zero egress fees and a Cloudflare CDN in front. Set lifecycle policy: photos kept 1 year if book never paid; PDFs kept 5 years post-order.

---

## 6. Authentication & Identity Flow

The system supports three sign-in methods that all converge on the same session model. The key abstraction: a `user` is separate from an `identity`. One user can hold many identities.

### 6.1 Phone OTP

```
1. User enters phone
   └─> POST /auth/otp/send { phone } → Twilio Verify
2. User enters code
   └─> POST /auth/otp/verify { phone, code }
        ├─> Twilio confirms code
        ├─> Find identity (provider='phone', subject=phone):
        │    ├─> Found → log in to existing user
        │    └─> Not found → create user + identity, sync Shopify customer
        └─> Return { accessToken (15m), refreshToken (30d) }
```

### 6.2 Email magic link

```
1. User enters email
   └─> POST /auth/email/send { email }
        ├─> Generate signed token (jose, HS256, 15-min TTL)
        ├─> Store hash in magic_link_tokens table
        └─> Send email via Resend with link to https://app.<domain>/auth/email?token=...
2. User clicks link
   └─> PWA calls GET /auth/email/verify?token=...
        ├─> Verify signature + TTL
        ├─> Mark consumed_at (single-use)
        ├─> Find identity (provider='email', subject=email):
        │    ├─> Found → log in to existing user
        │    └─> Not found → check if a Google identity has this email
        │         ├─> Yes → attach email identity to that user (auto-link)
        │         └─> No  → create user + email identity, sync Shopify customer
        └─> Return session
```

### 6.3 Google sign-in

```
1. PWA loads Google Identity Services, user taps "Continue with Google"
   └─> GIS returns ID token (JWT) on success
2. PWA calls POST /auth/google { idToken }
   └─> Backend:
        ├─> Verify JWT signature against Google JWKs (cached, refreshed hourly)
        ├─> Verify aud == GOOGLE_OAUTH_CLIENT_ID, iss in {accounts.google.com, ...}
        ├─> Extract sub (Google user ID) and email (verified)
        ├─> Find identity (provider='google', subject=sub):
        │    ├─> Found → log in to existing user
        │    └─> Not found → check if an email identity matches Google's email
        │         ├─> Yes → attach Google identity to that user (auto-link)
        │         └─> No  → create user + Google identity, sync Shopify customer
        └─> Return session
```

### 6.4 Account linking rules

**Auto-link is allowed only on verified-email match.** The principle: if Google asserts the user owns email X, and we already have a verified email identity for X, those are the same person.

| Sign-in event | Existing identities | Action |
|---|---|---|
| Phone OTP for new phone | None match | Create user |
| Phone OTP for new phone | User is already logged in via another method | Attach phone to that user (via `/auth/link/start`) |
| Email magic link for X | Google identity with email X exists | Auto-link email to that user |
| Google sign-in (email X) | Email identity X exists | Auto-link Google to that user |
| Phone OTP for new phone | An email or Google identity has a "claim phone" cookie | Link phone to that user |
| Any | Conflicting accounts already exist (e.g. user had two separate accounts pre-link) | Surface "merge accounts" flow — out of scope for v1, log and review manually |

**Auto-link is NOT done across phone and email/google.** A phone number alone doesn't prove ownership of an email account or vice versa. Linking phone to an existing email/Google account requires the user to be logged in and complete an explicit OTP via `/auth/link/start`.

### 6.5 Adding identities post-signup ("Account" screen)

Authenticated user can add identities from their account screen:
```
POST /auth/link/start { method: 'phone' | 'email' | 'google', identifier }
  → triggers the corresponding verification flow (OTP, magic link, or Google ID token)
POST /auth/link/confirm { method, proof }
  → verifies proof, attaches identity to current user
```

This is what unlocks WhatsApp ingestion for users who initially signed up with email or Google: they add phone as a secondary identity, and the WA matcher (which keys on `users.primary_phone`) starts working for them.

### 6.6 Shopify customer sync — multi-identity

On first sign-in, regardless of method:
1. Search Shopify by whichever identifier we have (email or phone)
2. If found, store `shopify_customer_id` on the user
3. If not found, create Shopify customer with whatever we have (email and/or phone)
4. On subsequent identity adds (e.g. user adds phone after Google signup), update the Shopify customer to include the new field

`primary_email` and `primary_phone` on `users` are denormalized for two reasons: fast Shopify search by either, and fast WhatsApp matching by phone.

### 6.7 Session model (unchanged)

- 15-min access token (memory in PWA)
- 30-day refresh token (HttpOnly + Secure cookie)
- Refresh rotates on every use; old refresh invalidated on rotation
- `/auth/logout` invalidates the current refresh family

---

## 7. Integration Specifications

### 7.1 WhatsApp Business API (Meta)

**Setup time-sensitive — apply Day 1.** Meta review can take 1–2 weeks.

- Register a WhatsApp Business Account, verify business
- Add a phone number, get a permanent system user access token
- Subscribe webhook to `messages` events, verify token endpoint at `/webhooks/whatsapp` (GET for verify, POST for events)
- Verify webhook signature on every POST: `X-Hub-Signature-256` HMAC-SHA256 with app secret
- For each `image` or `document` (image/*) message:
  1. Download media via `GET /v17.0/<media-id>` (token-authed)
  2. Match `from` (E.164 phone) to `users.primary_phone` (denormalized from the verified phone identity)
  3. If match, create `photos` row with `source='whatsapp'`, store to R2
  4. If no match, store in pending queue keyed by phone for 7 days; surface "claim" prompt on next OTP verify

**Mock for local dev:** A Hono test client + saved sample payloads from Meta docs. Don't wait on approval to build the pipeline.

### 7.2 Claude Haiku — Vision

- One call per spread. Input: spread photos (low-res for API), template name, optional user theme.
- System prompt enforces tone (warm, family-album), word budget (max 60 words), and language (match user's locale).
- Response cached: cache key = `sha256(sorted(photo_ids) + template_key + prompt_version)`. Re-use across regenerate-vs-rebuild.
- Concurrency limit: max 4 in-flight calls per user; queue rest.
- Rate-limit guard: token bucket across all users; back off on 429 with exponential delay.
- **Graceful degradation:** if Claude is unavailable, return empty narrative; UI lets user type their own.

Prompt skeleton:
```
You are writing a single short caption for one spread of a family photo book.
Tone: warm, intimate, present-tense, no clichés.
Limit: ≤ 60 words, 1–2 sentences.
Template: <template_key>
User theme (optional): <theme>
Photos provided as images. Describe the moment, not the photos.
Output: caption text only, no quotes, no markdown.
```

### 7.3 Shopify Storefront + Admin API

| Use | API | Operation |
|---|---|---|
| Get product list, variants | Storefront | `query products` |
| Create cart with custom attribute | Storefront | `cartCreate` with `attributes: [{ key: "book_project_id", value: "..." }]` |
| Redirect to checkout | Storefront | Use `cart.checkoutUrl` returned by `cartCreate` |
| Find customer by phone | Admin | `query customers(query: "phone:+91...")` |
| Create customer | Admin | `customerCreate` |
| Set order metafield | Admin | `metafieldsSet` (called by `orders/paid` handler to write `pdf_url`) |
| Webhook signature verify | — | HMAC-SHA256 of raw body with `SHOPIFY_API_SECRET`, compared to `X-Shopify-Hmac-Sha256` |

**Idempotency:** `orders/paid` can fire more than once. Handler must:
1. Check `book_projects.shopify_order_id` — if already set and PDF already generated, return 200 and exit
2. Otherwise, set order ID, enqueue PDF job, return 200

### 7.4 Google sign-in (Google Identity Services)

**Client side:**
- Load GIS script (`https://accounts.google.com/gsi/client`) with `defer`
- Render One Tap or button with `client_id = GOOGLE_OAUTH_CLIENT_ID`, `ux_mode='popup'`, callback receives `credential` (the ID token)
- Send to backend: `POST /auth/google { idToken: credential }`

**Backend verification (do not skip any step):**
1. Fetch Google JWKs from `https://www.googleapis.com/oauth2/v3/certs`, cache for 1 hour
2. Verify JWT signature using `kid` from the token header
3. Assert `aud === GOOGLE_OAUTH_CLIENT_ID`
4. Assert `iss` is `accounts.google.com` or `https://accounts.google.com`
5. Assert `exp` is in the future, `iat` is not too far in the past (5-min skew tolerance)
6. Assert `email_verified === true` — never trust an unverified Google email
7. Use `sub` as the stable identity subject (it doesn't change if the user changes email)

Use `google-auth-library` for the verification — don't roll your own. Even with a library, the assertions above need to be present.

**No client secret required** for ID-token verification flow. We never call Google APIs on the user's behalf, so we don't need an OAuth refresh token.

### 7.5 Email provider (magic link delivery)

Choose Resend (fast setup, Bun-friendly) or Postmark (better deliverability for transactional). Either works.

**Magic link mechanics:**
- Token format: `jose` JWT, HS256-signed with `MAGIC_LINK_SECRET`, claims `{ email, jti, iat, exp }`, 15-min TTL
- Persist a `magic_link_tokens` row with `sha256(token)` (so a DB leak doesn't yield live tokens)
- Email contains: link to `https://app.<domain>/auth/email?token=<jwt>`, plain-text fallback, sender = `login@<domain>`
- Single-use: on verify, set `consumed_at` and reject if non-null

**Rate limits:**
- 1 magic link per email per minute, 5 per hour, 20 per day
- 30 magic links per IP per hour

**Anti-phish text in the email body:** Include the requesting IP's coarse location ("Bengaluru, India"), and a "wasn't you?" line — standard for this pattern.

### 7.6 Print-on-demand provider

Choose one early (Day 3 spike). Candidates: Printful, Printify, or a dedicated photo book POD (Cloudprinter, Peecho, RPI Print) — the photo-book-specialist usually wins on print quality.

API contract regardless of choice:
- `POST /pod/orders` with `{ orderId, pdfUrl, sizeVariant, shippingAddress }`
- Idempotent on `orderId`
- Returns `pod_order_id`; store on `book_projects`
- Webhook back on print/ship status → update Shopify fulfillment

**Fallback:** If POD integration slips, a manual operator flow works for v1 — admin downloads PDF from Shopify order metafield, places print order manually. Build the integration as a job queue handler so the swap is just changing the implementation.

---

## 8. Production Requirements

### 8.1 Security

| Control | How |
|---|---|
| TLS everywhere | HTTPS-only on Vercel + Fly; HSTS header |
| Auth tokens | JWT signed with rotating secret; HttpOnly + Secure cookies for refresh |
| OTP rate limit | 1/min and 5/hour per phone; 20/hour per IP |
| Login rate limit | 10 verify attempts/hour per phone before lockout |
| Magic link rate limit | 1/min, 5/hour, 20/day per email; 30/hour per IP |
| Magic link tokens | JWT (HS256, 15-min TTL) + DB row keyed on `sha256(token)`; single-use via `consumed_at` |
| Google ID token | Verify against Google JWKs; assert `aud`, `iss`, `exp`, `email_verified === true` |
| Account linking | Auto-link only on verified-email match; phone↔email/google linking requires authenticated session |
| Webhook signature verify | Shopify HMAC, WhatsApp `X-Hub-Signature-256` — reject invalid before parsing |
| Presigned URL TTL | 5–15 min for upload, 60 min for download |
| Image validation | Server-side MIME sniff (magic bytes), max 25 MB per photo, reject SVG/HTML |
| EXIF strip on upload | `sharp().rotate().withMetadata({})` — drops GPS and camera fingerprint |
| CORS | Allowlist PWA origin only |
| CSP on PWA | `default-src 'self'; img-src 'self' https://<r2-cdn>; connect-src 'self' https://api.<your>; script-src 'self' https://accounts.google.com` |
| Secret management | Fly secrets / Vercel env vars; never in repo; rotate quarterly |
| Database | Connection over TLS; least-privilege role for app |
| PII in logs | Phone numbers redacted to last 4 digits; emails redacted to `f***@domain.com`; Google `sub` is hashed |

### 8.2 Observability

| Layer | Tool | What |
|---|---|---|
| Errors (FE + BE) | Sentry | Sourcemaps, release tracking, user feedback widget |
| Logs | Pino → log drain (Fly Logs / Better Stack) | Structured JSON; request ID on every line |
| Uptime | Better Stack or UptimeRobot | `/health` ping every 1 min |
| Performance | Sentry Performance + simple StatsD counters | Hot routes: photo upload, narrative gen, PDF gen |
| Business metrics | Postgres queries + a small `/admin/stats` endpoint | DAU, books created, books paid, PDF success rate |

Add a request ID middleware first thing — every log line, every error, every Sentry breadcrumb tags the same `req_id`.

### 8.3 Performance budgets

| Metric | Target |
|---|---|
| OTP send latency p95 | < 1s |
| Photo upload presign p95 | < 200ms |
| Narrative gen p95 | < 5s (Claude-bound) |
| PDF gen p95 (40-page book) | < 30s (background job, not blocking) |
| Editor first paint | < 2s on 4G mobile |
| PWA install bundle | < 250 KB gzipped initial JS |

### 8.4 Reliability

- **Idempotency** on every webhook handler and every POD call
- **Background jobs** for PDF generation and POD handoff — webhook returns 200 fast
- **Retry policy** for POD: exponential backoff, 5 attempts, then page on-call
- **Degraded modes** documented:
  - Claude down → manual narrative entry
  - WhatsApp webhook down → photos queue server-side, replayed on recovery
  - POD down → orders move to "queued for printing", admin can replay
- **Backups:** Postgres daily snapshot retained 30 days (managed Postgres handles this); R2 versioning enabled on PDF prefix

---

## 9. Deployment Architecture

| Layer | Platform | Notes |
|---|---|---|
| PWA | Vercel | Auto-deploy from `main`; preview deploys per PR; PWA cache headers |
| Bun/Hono backend | Fly.io | Bun Docker image; 2 small machines for HA; auto-scale on CPU |
| Postgres | Neon (or Supabase) | Branchable; preview env per PR optional |
| Object storage | Cloudflare R2 | Public CDN domain for photos; private for PDFs (presigned reads) |
| DNS | Cloudflare | Apex → Vercel; `api.` → Fly; `cdn.` → R2 public bucket |
| CI/CD | GitHub Actions | Lint, typecheck, test, deploy on green main |
| Secret store | Fly secrets + Vercel env | Rotate Shopify, Twilio, Anthropic, Meta tokens quarterly |

**Domains:**
- `app.<domain>` → PWA
- `api.<domain>` → Bun
- `cdn.<domain>` → R2 photos
- `qr.<domain>` → QR shortener route on Bun (kept short for printability)

---

## 10. Environment Variables

```
# --- Bun core ---
DATABASE_URL=postgres://...
JWT_SECRET=...
JWT_REFRESH_SECRET=...

TWILIO_ACCOUNT_SID=...
TWILIO_AUTH_TOKEN=...
TWILIO_VERIFY_SERVICE_SID=...

GOOGLE_OAUTH_CLIENT_ID=...           # for ID token aud verification (no client secret needed)

EMAIL_PROVIDER=resend                 # or 'postmark'
RESEND_API_KEY=...
EMAIL_FROM=login@<domain>
EMAIL_REPLY_TO=support@<domain>
MAGIC_LINK_SECRET=...                 # signs magic link JWTs
APP_BASE_URL=https://app.<domain>     # used to build magic link URLs

ANTHROPIC_API_KEY=...
ANTHROPIC_MODEL=claude-haiku-4-5-20251001

SHOPIFY_STORE_DOMAIN=yourstore.myshopify.com
SHOPIFY_STOREFRONT_TOKEN=...
SHOPIFY_ADMIN_TOKEN=...
SHOPIFY_API_SECRET=...           # for webhook HMAC

WHATSAPP_APP_SECRET=...           # for webhook signature
WHATSAPP_VERIFY_TOKEN=...         # for webhook GET verify
WHATSAPP_ACCESS_TOKEN=...         # system user token for media download
WHATSAPP_PHONE_NUMBER_ID=...

R2_ACCOUNT_ID=...
R2_ACCESS_KEY_ID=...
R2_SECRET_ACCESS_KEY=...
R2_BUCKET=...
R2_PUBLIC_BASE=https://cdn.<domain>

POD_API_KEY=...
POD_API_BASE=...

SENTRY_DSN=...
LOG_LEVEL=info
ALLOWED_ORIGINS=https://app.<domain>

# --- PWA (build-time) ---
VITE_API_BASE=https://api.<domain>
VITE_R2_PUBLIC_BASE=https://cdn.<domain>
VITE_GOOGLE_OAUTH_CLIENT_ID=...      # same value as backend; loaded by GIS
VITE_SENTRY_DSN=...
```

---

## 11. Build Plan (mapped to existing 3-week timeline)

This refines the existing WBS — same days, same module ownership, with production gates added.

### Week 1 — Foundation + integrations spike (Days 1–7)

**Day 1 (both):**
- Apply for WhatsApp Business API immediately
- Create Shopify dev store, generate API tokens
- Provision Neon Postgres, R2 bucket, Vercel project, Fly app
- Create Google Cloud project, configure OAuth consent screen, generate OAuth client ID for the PWA origin
- Sign up for Resend (or Postmark), verify sending domain (DNS DKIM/SPF takes 24h to propagate — start now)
- Repo scaffolds (PWA + Bun) with CI green from day one
- Add Sentry, request-ID middleware, `/health` endpoint to Bun before any feature code

**Days 2–3 — Spikes (Person B, in parallel with Person A on UI scaffold):**
- 2-hour Shopify customer-by-phone spike → confirm phone search works as expected
- 2-hour POD provider evaluation → pick one, get sandbox key
- 2-hour Claude Haiku vision spike → confirm latency, image-size limits

**Days 3–7:** Per existing WBS. Auth API + UI, photo upload (presigned), Shopify product browse.

**Production gate at end of Week 1:**
- All secrets in Fly/Vercel, nothing in repo
- HMAC verification working on a stub Shopify webhook
- One photo round-trips through R2 with EXIF stripped (verify with `exiftool`)
- One staging deploy of PWA + API live behind real domain
- All three sign-in methods working end-to-end (phone OTP, email magic link, Google) and converging on the same `/me` payload
- Account-linking happy path verified: sign in with Google, then add phone, confirm WhatsApp ingestion now matches

### Week 2 — Core product (Days 8–14)

Per existing WBS: editor canvas, templates, WhatsApp ingestion, AI narrative, book project state.

**Production additions:**
- WhatsApp webhook signature verification before parsing
- Claude response cache by photo-set hash
- Idempotency key on book project saves (avoid lost updates from concurrent edits)
- Background job queue (`pg-boss`) wired in — narrative gen and PDF gen go through it

**Production gate at end of Week 2:**
- E2E: phone OTP → upload photo → create book → AI narrative on a real spread
- WhatsApp test message from real phone arrives in user's photo library
- All API routes have rate limiting middleware

### Week 3 — Commerce, output, hardening (Days 15–21)

Per existing WBS: QR + flip-book, PDF generation, Shopify cart/checkout, fulfillment webhook.

**Production additions:**
- `orders/paid` webhook is idempotent and enqueues PDF generation as a job
- POD integration as a job handler (or stub + manual flow)
- Playwright E2E suite covering the critical path
- Lighthouse PWA audit ≥ 90 on mobile
- Load test: 50 concurrent photo uploads, 10 concurrent PDF generations
- Error budget: zero unhandled exceptions in 24h soak

**Production gate at end of Week 3:**
- Full path from OTP → checkout → paid → PDF generated → POD acknowledged → user sees order status
- Sentry alerting on backend 5xx and unhandled FE errors
- Uptime monitor pinging `/health` every minute
- Runbook written for top-5 likely incidents

---

## 12. Pre-launch Checklist

Run this 48 hours before flipping the public DNS.

### Functional
- [ ] Phone OTP flow on iOS Safari, Android Chrome, mobile Firefox
- [ ] Email magic link delivers within 30s, link opens PWA and signs user in
- [ ] Google sign-in works on mobile (popup mode) and desktop
- [ ] Same email used in Google sign-in then magic link → lands on the same account (auto-link verified)
- [ ] Phone OTP for new number while logged in via Google → phone added as identity, NOT a new account
- [ ] Camera capture works on iOS (most fragile)
- [ ] Photo upload from gallery on Android with mixed content URIs
- [ ] WhatsApp ingestion with a real (not mocked) message
- [ ] WhatsApp ingestion correctly fails closed for users without a verified phone identity
- [ ] Editor: drag, drop, swap, reorder spreads
- [ ] AI narrative regeneration produces different output
- [ ] QR scanned with phone camera resolves to flip-book
- [ ] Checkout completes end-to-end with a real test card
- [ ] `orders/paid` webhook fires once and PDF appears in admin metafield
- [ ] PDF opens in Adobe Reader and Preview — no broken layout, no missing fonts

### Security
- [ ] All secrets confirmed not in repo (`git log -p | grep -i secret` scrubbed)
- [ ] Webhook endpoints reject invalid signatures with 401
- [ ] OTP endpoint rate-limit triggers on 6th attempt
- [ ] Magic link rate-limit triggers on 6th attempt per email
- [ ] Magic link cannot be reused after first click (single-use enforced)
- [ ] Expired magic link returns clear error, not 500
- [ ] Google ID token with wrong `aud` is rejected
- [ ] Google ID token with `email_verified: false` is rejected
- [ ] Presigned URLs expire on schedule
- [ ] Uploaded photo with malicious EXIF GPS — confirmed stripped
- [ ] CORS rejects `https://evil.com`
- [ ] `Authorization: Bearer expired_token` returns 401, not 500

### Observability
- [ ] Sentry receives a deliberate test exception from FE and BE
- [ ] Logs include request ID, route, status, latency
- [ ] `/health` returns 200; degraded if DB or R2 unreachable
- [ ] Uptime monitor configured with on-call notification

### Performance
- [ ] Lighthouse PWA score ≥ 90 mobile
- [ ] First contentful paint < 2s on slow 4G
- [ ] PDF generation completes within 30s for 40-page book
- [ ] Database has indexes on `users.primary_email`, `users.primary_phone`, `identities(provider, subject)`, `photos.user_id`, `book_projects.user_id`, `qr_codes.shortcode`

### Operational
- [ ] Backup job tested by restoring to a scratch DB
- [ ] Runbook entry for: payment captured but PDF generation failed
- [ ] Runbook entry for: WhatsApp webhook down for >1 hour
- [ ] On-call rotation defined (even if it's the two of you)

---

## 13. Post-launch / v2 Roadmap

Things explicitly deferred from v1 — track them but don't build:

- More than 3 templates (custom layout builder)
- Flip-book CSS page-flip animation (current: paginated static preview)
- Multi-currency via Shopify Markets
- Shopify multipass for seamless checkout login
- Loyalty / referral program
- Admin dashboard for content moderation
- White-label scope
- Real-time collaboration on a book
- Photo deduplication across uploads
- Advanced narrative controls (tone presets, language overrides per spread)
- Refund + reprint flow (manual via Shopify admin for v1)

---

## 14. Risks (compressed timeline)

| Risk | Mitigation |
|---|---|
| WhatsApp Business approval slips past Day 7 | Day-1 application; mock webhook locally; ship without WA if needed and add via point release |
| Editor canvas overruns budget | Hard cap at 3 templates; defer custom layouts; canvas uses simple absolute positioning, not a full graphics engine |
| Shopify customer / phone matching edge cases | Day-3 spike resolves contract; fallback writes phone to metafield even if customer record exists differently |
| PDF layout breaks at print dpi | `react-pdf` for predictable layout; reserve a 2-hour buffer Day 17 for print-test cycle with POD sandbox |
| `orders/paid` fires twice and we charge twice for POD | Idempotency on order ID at every step from webhook → job → POD call |
| Conflicting accounts (user signed up with Google, separately with email, separately with phone — three accounts for one person) | Auto-link covers Google↔email; phone↔email/google requires explicit link while logged in. Pre-link prompt on second sign-in: "We see you have an account with email X — sign in there to link this phone." Manual merge tool deferred to v2 |
| Claude API quota / cost spike | Cache by photo-set hash; concurrency cap; budget alarm at $X/day |
| One-person illness in 3-week sprint | All deliverables checked into `main` daily; pair on Friday afternoons; don't end any week with WIP only on one machine |

---

**End of plan.** Treat sections 8 (security), 11 (gates), and 12 (checklist) as non-negotiable; everything else is engineering judgment to flex on as you learn.
