<div align="center">
  <img src="assets/images/lazy-notes-logo.png" alt="Lazy Notes Logo" width="88" height="88" />

  <h1>Lazy Notes</h1>
  <p><strong>Stay Lazy, Learn Smart.</strong></p>

  <p>
    Turn long YouTube lectures into structured study notebooks, transcript-grounded clickable timestamps, encrypted cloud storage, and print-ready PDFs with typeset mathematics.
  </p>

  <p>
    <img src="https://img.shields.io/badge/Frontend-HTML5%20%7C%20CSS3%20%7C%20Vanilla%20JS-18181b?style=flat-square" alt="Frontend Stack" />
    <img src="https://img.shields.io/badge/Backend-Supabase%20Edge%20Functions-3ecf8e?style=flat-square&logo=supabase&logoColor=white" alt="Supabase Edge Functions" />
    <img src="https://img.shields.io/badge/AI-Gemini%203.5%20Flash--Lite-4285f4?style=flat-square&logo=google&logoColor=white" alt="Gemini" />
    <img src="https://img.shields.io/badge/Encryption-AES--256--GCM%20Envelope-ca8a04?style=flat-square" alt="AES-256-GCM" />
    <img src="https://img.shields.io/badge/PDF-jsPDF%204.2.1%20%2B%20MathJax%203.2.2-27272a?style=flat-square" alt="PDF Engine" />
    <img src="https://img.shields.io/badge/Tests-41%2F41%20Passing-16a34a?style=flat-square" alt="Test Status" />
    <img src="https://img.shields.io/badge/Status-Local%20Dev%20%7C%20Not%20Yet%20Deployed-52525b?style=flat-square" alt="Deployment Status" />
  </p>
</div>

---

## Overview

Students routinely spend hours pausing, rewinding, and transcribing long video lectures just to assemble usable revision material. **Lazy Notes** automates that workflow by extracting timestamped transcripts from public YouTube lectures (up to **120 minutes / 2 hours**), organizing them into structured study notes with grounded clickable timestamps, encrypting saved notes at rest, and exporting clean multi-page PDFs directly in the browser.

> **Project Status:** Lazy Notes is currently running in local development and has **not yet been deployed** to a public production domain. Production deployment instructions are included below.

---

## Key Features

- **Lecture-to-Notebook Generation:** Converts public YouTube lectures (up to **120 minutes / 2 hours** for guest users and **180 minutes / 3 hours** for signed-in users) into structured topics, summaries, bullets, formulas, examples, callouts, and key takeaways.
- **Grounded Clickable Timestamps:** Maps timestamps deterministically to real transcript segments (`segmentIndex`) rather than trusting model-invented timestamps.
- **Interactive Study Notebook:** Responsive split-panel reader with embedded YouTube player, dark/light theme support, favourites, pinning, editing, and subject folders.
- **High-Resolution PDF Export with MathJax:** Client-side PDF generation powered by locally bundled **jsPDF 4.2.1** and **MathJax 3.2.2** SVG output, supporting nested fractions, roots, matrices, integrals, summations, Greek symbols, chemical subscripts, and preferred `cosec` notation.
- **Authentication & Security:** Supabase Auth (PKCE), Google OAuth, email/password authentication, and **8-digit email OTP** flows for both signup verification and password recovery.
- **Encrypted Cloud Library:** Server-managed **AES-256-GCM envelope encryption at rest** with per-user Data Encryption Keys (DEKs), versioned Master Key Encryption Keys (KEKs), fresh 96-bit IVs, and Additional Authenticated Data (AAD) binding.
- **Dashboard Overview & Library Management:** Dedicated study overview displaying live note counts and dual animated circular progress rings for hourly and daily usage limits, plus origin-aware notebook action menus and instant optimistic favourite toggles.
- **Guest Trial Mode:** Allows 1 free note generation per day per SHA-256 hashed IP without requiring account creation.
- **Security Hardening:** Strict CSP, HSTS, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, SHA-384 SRI on CDN scripts, prototype-pollution filtering, and persistent PostgreSQL-backed rate limiting.

---

## Technology Stack

| Layer | Technology | Details |
|---|---|---|
| **Frontend** | HTML5, CSS3, Vanilla JS | Zero-build multi-page architecture; no framework runtime |
| **Auth Client** | `@supabase/supabase-js` `2.49.4` | Pinned CDN script with SHA-384 SRI and PKCE flow |
| **Backend Compute** | Supabase Edge Functions (Deno / TypeScript) | 4 server-side functions (`validate-url`, `generate-notes`, `notes-crypto`, `delete-account`) |
| **Database** | PostgreSQL (Supabase) | Row Level Security (RLS), atomic RPC rate limiting, envelope key storage |
| **AI Generation** | Google Gemini API | Primary: `gemini-3.5-flash-lite`; Fallback: `gemini-3.1-flash-lite` |
| **Transcripts** | Supadata API | Timestamped YouTube caption extraction up to 300,000 chars |
| **PDF & Math** | jsPDF `4.2.1` + MathJax `3.2.2` | Locally bundled in `lazy-pdf/`; zero external CDN dependency for exports |
| **Static Hosting** | Vercel / Netlify / Cloudflare Pages | Preconfigured headers in `vercel.json` and `_headers` |
| **Testing** | Node.js built-in test runner | 7 suites, 41 automated unit/integration/security tests |

---

## System Architecture

```mermaid
flowchart LR
  subgraph Client["Browser Client (Static HTML / CSS / Vanilla JS)"]
    UI["Landing, Auth & Workspace Pages"]
    PDF["Local PDF Engine\n(jsPDF 4.2.1 + MathJax 3.2.2)"]
    SDK["Supabase JS Client (PKCE)"]
  end

  subgraph Supabase["Supabase Platform"]
    Auth["Supabase Auth\n(Google OAuth + 8-Digit OTP)"]
    subgraph Edge["Edge Functions (Deno)"]
      Val["validate-url"]
      Gen["generate-notes"]
      Crypto["notes-crypto\n(AES-256-GCM Envelope)"]
      Del["delete-account"]
    end
    DB[("PostgreSQL + RLS\nnotes, profiles, user_encryption_keys,\napi_usage, legal_acceptances")]
  end

  subgraph External["Server-Side External APIs"]
    Supadata["Supadata API\n(Transcripts & Timing)"]
    Gemini["Google Gemini API\n(gemini-3.5-flash-lite)"]
  end

  UI --> SDK
  UI --> PDF
  SDK --> Auth
  SDK --> Val
  SDK --> Gen
  SDK --> Crypto
  SDK --> Del
  Gen --> Supadata
  Gen --> Gemini
  Gen --> DB
  Crypto --> DB
  Del --> DB
  Del --> Auth
```

---

## How It Works

1. **URL Submission & Validation:** The user pastes a YouTube lecture URL on `generate.html` (or uses the guest trial on `index.html`). `validate-url` verifies URL format and extracts the canonical video ID.
2. **Quota & Concurrency Check:** `generate-notes` enforces persistent hourly, daily, global, and guest limits plus a per-user concurrency lock in PostgreSQL.
3. **Transcript Extraction & Duration Enforcement:** Supadata fetches timestamped captions (up to `300,000` characters). Duration is derived **server-side** from transcript timing and must be `<= 120 minutes (7,200 seconds)`. Oversized videos fail fast with `422 VIDEO_TOO_LONG` before Gemini is called.
4. **Structured Note Generation:** Long transcripts are dynamically chunked on natural boundaries and processed by Gemini (`gemini-3.5-flash-lite` with fallback models). Returned timestamps are grounded strictly to real transcript segment indices.
5. **Interactive Reading & Encrypted Save:** Generated notes open immediately in the split-panel reader. Authenticated users can save notes through `notes-crypto`, which encrypts the payload with AES-256-GCM before storing it in PostgreSQL.
6. **Client-Side PDF Export:** Exporting invokes `window.LazyNotesPDF.downloadStudyNotesPDF(bundle)`. Formulas are parsed with balanced-brace logic, rendered as high-resolution MathJax SVG images, laid out dynamically with variable descriptions, and saved directly in the browser.

---

## Project Structure

```text
LazyNotes/
├── assets/
│   ├── icons/                # favicon.png, favicon.svg, apple-touch-icon.png (180×180)
│   └── images/               # lazy-notes-logo.png, og-preview.png (1200×630), Lazy Boo mascots
├── css/                      # Theme, workspace, dashboard, OTP, password toggle & landing styles
├── js/
│   ├── auth.js               # Supabase Auth helpers, OAuth, 8-digit OTP & centralized error mapping
│   ├── crypto-client.js      # Frontend client for notes-crypto Edge Function
│   ├── supabase-client.js    # Public Supabase URL & publishable key configuration
│   ├── pages/                # Page controllers (landing, dashboard-home, generate-page, notes-library, settings-page, auth-pages)
│   └── shared/               # Reusable modules (workspace-shell, pdf-adapter, otp-ui, password-toggle, router-guard, theme, toast)
├── lazy-pdf/                 # Locally bundled jsPDF 4.2.1, MathJax 3.2.2, math-config.js, lazy-notes-pdf.js & licenses
├── supabase/
│   ├── config.toml           # Edge Function gateway configuration
│   ├── functions/
│   │   ├── _shared/          # auth.ts, cors.ts, crypto.ts, gemini.ts, rate-limit.ts, transcript.ts, types.ts, validators.ts
│   │   ├── validate-url/     # Public URL format validation helper
│   │   ├── generate-notes/   # Authenticated + 1/day guest note generation pipeline
│   │   ├── notes-crypto/     # Authenticated AES-256-GCM encrypt/decrypt CRUD & quota endpoint
│   │   └── delete-account/   # Re-authenticated account deletion & cleanup orchestration
│   └── migrations/
│       ├── 202612060001_envelope_encryption_keys.sql
│       ├── 202612060002_persistent_rate_limiting.sql
│       ├── 202612060003_legal_acceptances.sql
│       └── 202612150001_fix_account_deletion_permissions.sql
├── tests/                    # 7 automated test suites (41 tests)
├── .env.example              # Safe environment variable template (placeholders only)
├── .gitignore                # Excludes secrets, .env*, supabase/.temp/, scratch/, logs
├── .vercelignore             # Excludes backend, tests, scratch & PDF demos from static deployment
├── vercel.json               # Production security headers & cleanUrls config
├── _headers                  # Security headers template for Netlify / Cloudflare Pages
└── *.html                    # Landing, auth, protected workspace, legal & 404 pages
```

---

## AI & Transcript Processing

- **Primary Model:** `gemini-3.5-flash-lite` (configurable via `GEMINI_MODEL`).
- **Fallback Chain:** `gemini-3.1-flash-lite` (primary fallback), followed by `gemini-3.5-flash` and `gemini-3.6-flash` (secondary fallbacks). `gemini-3.8-flash` is defined as an optional quality model and excluded from default free-tier fallbacks.
- **Retry & Budget Control:** Exponential backoff with `Retry-After` respect, `GEMINI_MAX_RETRIES=2`, `GEMINI_TIMEOUT_MS=25000`, and `GEMINI_TOTAL_BUDGET_MS=105000`.
- **Long-Video Coverage:** `MAX_TRANSCRIPT_CHARS=300000` with boundary-aware chunking across lectures up to **120 minutes (7,200 seconds)**. Trailing chunks are preserved without silent truncation.
- **Prompt Injection Hardening:** Raw captions are sanitized (`cleanTranscriptText`), stripped of delimiter spoofing tags, and treated strictly as untrusted input.
- **Timestamp Grounding:** Every displayed timestamp references a real transcript segment index returned by the backend and maps deterministically to YouTube playback seconds.

---

## Authentication, OAuth & 8-Digit Email OTP

- **Supabase Auth (PKCE):** Sessions are managed via the official Supabase JS SDK (`@supabase/supabase-js@2.49.4`).
- **Email/Password + 8-Digit OTP:**
  - Signup confirmation uses `supabase.auth.verifyOtp({ email, token, type: 'email' })` and `supabase.auth.resend({ type: 'signup', email })`.
  - Password recovery uses `resetPasswordForEmail()` followed by `verifyOtp({ email, token, type: 'recovery' })` inside a separate recovery flow that prevents accidental dashboard redirects and clears the recovery session on completion or cancellation.
  - Leading zeros are preserved by treating OTP values as strings.
  - Shared `LazyNotesOtpUI` component features 4+4 grouped boxes, paste support, auto-submit on the 8th digit, circular resend timer, and centralized ambiguous-error messaging (`"That code didn't work. Check it or request a new one."`).
- **Google OAuth:** Supported for sign-in and account creation. Settings automatically detects OAuth-only accounts and adapts password options accordingly.
- **Protected Workspace Routing:** All five protected pages (`dashboard.html`, `generate.html`, `my-notes.html`, `favourites.html`, `settings.html`) include an anti-FOUC auth gate, hidden workspace shell, and `router-guard.js` open-redirect protection.

---

## Database & Row Level Security

Database schema changes are versioned inside `supabase/migrations/`:

| Migration | Purpose |
|---|---|
| `202612060001_envelope_encryption_keys.sql` | Evolves `public.user_encryption_keys` for envelope encryption (`kek_version`, `wrapping_scheme`, unique `user_id`) and revokes all direct privileges from `anon` and `authenticated`. |
| `202612060002_persistent_rate_limiting.sql` | Adds persistent PostgreSQL rate-limiting tables and atomic RPCs (`api_usage`, `api_concurrency_locks`, quota status lookup). |
| `202612060003_legal_acceptances.sql` | Records user acceptance of legal policies. |
| `202612150001_fix_account_deletion_permissions.sql` | Grants `DELETE` on `user_encryption_keys` strictly to `service_role` and adds `cleanup_deleted_user_artifacts(UUID)` (`SECURITY DEFINER`, `service_role` only). |

- All `public.notes` operations inside `notes-crypto` execute using the caller's verified JWT so PostgreSQL RLS policies remain strictly enforced.
- Frontend clients cannot read or modify `public.user_encryption_keys` directly.

---

## Encryption Architecture (Important Distinction)

Lazy Notes uses **server-managed AES-256-GCM envelope encryption at rest** — **not** zero-knowledge end-to-end encryption (E2EE).

- **Per-User DEK:** Each user receives a random 256-bit Data Encryption Key stored wrapped inside `public.user_encryption_keys`.
- **Versioned Master KEK:** DEKs are wrapped using server-side Master Key Encryption Keys (`LAZY_NOTES_KEK_V*` and `LAZY_NOTES_ACTIVE_KEK_VERSION`). Supporting multiple versions enables zero-downtime key rotation.
- **Per-Note Security:** Every note save and edit generates a fresh 96-bit IV and binds ciphertext using Additional Authenticated Data (AAD) tied to the owner and note ID.
- **Fail-Closed Guarantee:** Missing KEKs, tampered ciphertexts, modified IVs, or cross-user AAD mismatches fail closed without ever writing plaintext fallback rows.
- **Password Resets Preserve Notes:** Because DEKs are wrapped by the server-managed KEK (not derived from the user's password), resetting a password never invalidates or regenerates access to saved notes.

---

## API Security, Validation & Rate Limiting

All four Edge Functions set `verify_jwt = false` in `supabase/config.toml` to support asymmetric ECC/ES256 tokens and public/guest flows, while enforcing authorization **explicitly in code**:

| Endpoint | Access Model | Limits & Protections |
|---|---|---|
| `validate-url` | Public helper | `20 req/min`, 2 KB JSON body limit, CORS allowlist, optional Bearer check |
| `generate-notes` | Protected + Guest trial | Auth: `5/hr`, `15/day`, `60/day` global; Guest (`guestMode: true` with no auth header): `1/day` per SHA-256 hashed IP; concurrency lock (`150s` TTL); `<= 7200s` duration check |
| `notes-crypto` | Strictly protected | Unconditional `verifyAuthenticatedUser(req)` (`401` on invalid/missing JWT), `60 req/min`, caller-JWT RLS queries |
| `delete-account` | Strictly protected | Requires `DELETE` confirmation, password verification (or 15-min OAuth session freshness), and `service_role`-only cleanup RPC |

Additional API safeguards:
- Strict `Content-Type: application/json` enforcement (`415` otherwise).
- Recursive prototype-pollution key rejection (`__proto__`, `constructor`, `prototype`).
- Origin allowlist via `ALLOWED_ORIGINS` (no wildcard `*` in production).
- Persistent rate limiting **fails closed (`503`)** if PostgreSQL is unreachable.
- Sanitized JSON error responses and structured security event logs (never logging tokens, OTPs, passwords, or keys).

---

## Interactive Notebook & PDF Export with MathJax

- Loaded locally in strict order on supported pages:
  1. `lazy-pdf/jspdf.umd.min.js` (`jsPDF 4.2.1`)
  2. `lazy-pdf/math-config.js` (`startup.typeset: false`, `svg.fontCache: 'none'`, `tex.packages: ['base','ams']`)
  3. `lazy-pdf/tex-svg.js` (`MathJax 3.2.2`)
  4. `lazy-pdf/lazy-notes-pdf.js`
  5. `js/shared/pdf-adapter.js` (normalizes new & legacy saved notes and cancels pending exports on logout/account switch/pagehide)
- Supports balanced-brace nested LaTeX parsing, Unicode-to-TeX math normalization, automatic scaling for wide/tall equations, matrix `&` alignment inside matrix environments, variable legends beneath formulas, readable recursive fallback formatting, and preserved `cosec` notation.
- `lazy-pdf/jspdf-LICENSE.txt` and `lazy-pdf/mathjax-LICENSE.txt` are preserved. Demo files (`demo.html`, `chemistry.html`, `README.md`) are excluded from deployment in `.vercelignore`.

---

## Local Setup (Windows PowerShell)

### Prerequisites
- Python 3.x (for local static HTTP serving)
- Node.js 22+ (for running automated TypeScript tests via `node --test`)
- A Supabase project with Google OAuth and custom SMTP (optional for local UI preview)

### Run Locally
```powershell
git clone https://github.com/rupanti0408-stack/LazyNotes.git
cd LazyNotes
python -m http.server 8000
```

Open `http://localhost:8000/` in your browser.

---

## Environment Variables

Copy `.env.example` to `supabase/.env.local` for local Edge Function development, or configure production secrets via Supabase CLI. **Never commit real keys.**

<details>
<summary>View Environment Variable Reference (Placeholders Only)</summary>

| Variable | Scope | Default / Example | Purpose |
|---|---|---|---|
| `GEMINI_API_KEY` | Server-side | `your_google_ai_studio_gemini_api_key` | Google Gemini API key |
| `SUPADATA_API_KEY` | Server-side | `your_supadata_free_tier_api_key` | Supadata transcript API key |
| `LAZY_NOTES_KEK_V1` | Server-side | `replace_with_32_byte_base64_master_key` | 32-byte Base64 AES-256-GCM Master KEK |
| `LAZY_NOTES_ACTIVE_KEK_VERSION` | Server-side | `1` | Active KEK version for wrapping new DEKs |
| `GEMINI_MODEL` | Server-side | `gemini-3.5-flash-lite` | Primary Gemini model |
| `GEMINI_FALLBACK_MODEL` | Server-side | `gemini-3.1-flash-lite` | First fallback Gemini model |
| `GEMINI_SECONDARY_FALLBACK_MODELS` | Server-side | `gemini-3.5-flash,gemini-3.6-flash` | Secondary fallback models |
| `GEMINI_MAX_RETRIES` | Server-side | `2` | Retries on transient upstream failures |
| `GEMINI_TIMEOUT_MS` | Server-side | `25000` | Per-attempt timeout (ms) |
| `GEMINI_TOTAL_BUDGET_MS` | Server-side | `105000` | Total generation retry budget (ms) |
| `TRANSCRIPT_TIMEOUT_MS` | Server-side | `25000` | Supadata request timeout (ms) |
| `ALLOWED_ORIGINS` | Server-side | `http://localhost:8000,http://127.0.0.1:8000` | Exact allowed CORS origins (HTTPS in production) |
| `RL_GENERATE_HOURLY` | Server-side | `5` | Hourly note generation limit per user |
| `RL_GENERATE_DAILY` | Server-side | `15` | Daily note generation limit per user |
| `RL_GENERATE_GLOBAL_DAILY` | Server-side | `60` | Application-wide daily generation cap |
| `RL_GENERATE_LOCK_TTL_SEC` | Server-side | `150` | Per-user concurrency lock TTL (seconds) |
| `RL_VALIDATE_PER_MIN` | Server-side | `20` | Per-minute limit for `validate-url` |
| `RL_NOTES_PER_MIN` | Server-side | `60` | Per-minute limit for `notes-crypto` |
| `MAX_VIDEO_DURATION_SECONDS` | Server-side | `7200` | Maximum video duration (`120 minutes`) |
| `SUPABASE_URL` | Frontend (public) | `https://your-project-ref.supabase.co` | Public project URL in `js/supabase-client.js` |
| `SUPABASE_PUBLISHABLE_KEY` | Frontend (public) | `your_supabase_publishable_or_anon_key` | Browser-safe publishable/anon key |

</details>

---

## Supabase Edge Functions Deployment

```powershell
# 1. Authenticate and link your Supabase project
supabase login
supabase link --project-ref <your-project-ref>

# 2. Set production secrets (never use wildcard * for ALLOWED_ORIGINS)
supabase secrets set GEMINI_API_KEY=<value> SUPADATA_API_KEY=<value> LAZY_NOTES_KEK_V1=<base64-key> LAZY_NOTES_ACTIVE_KEK_VERSION=1 ALLOWED_ORIGINS=https://<your-production-domain> MAX_VIDEO_DURATION_SECONDS=7200

# 3. Apply database migrations
supabase db push

# 4. Deploy Edge Functions
supabase functions deploy validate-url
supabase functions deploy generate-notes
supabase functions deploy notes-crypto
supabase functions deploy delete-account
```

> **Auth Configuration Reminder:** In Supabase Dashboard → Authentication, configure your production **Site URL**, **Redirect URLs**, Google OAuth callback, custom SMTP provider, and ensure both **Confirm Signup** and **Reset Password** email templates use `{{ .Token }}` for 8-digit OTP delivery.

---

## Vercel Deployment Configuration

Lazy Notes ships ready for zero-build static deployment:

- **`vercel.json`:** Enables `cleanUrls` and sets `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy`.
- **`_headers`:** Equivalent security headers template for Netlify / Cloudflare Pages.
- **`.vercelignore`:** Excludes `supabase/`, `tests/`, `.env*`, `.git/`, `README.md`, `scratch/`, and `lazy-pdf/` demo files from public static builds.
- **Before deploying:** Replace `https://REPLACE_WITH_PRODUCTION_DOMAIN` in `index.html` (`canonical`, `og:url`, `og:image`, and `twitter:image`) with your exact production HTTPS domain.

---

## Automated Testing

Run the complete local test suite using Node.js:

```powershell
node --test tests\*.test.ts
```

Latest verified local result: **41 / 41 passed, 0 failed, 0 skipped**.

| Suite | Coverage |
|---|---|
| `tests/backend.test.ts` | YouTube URL validation, transcript cleaning, timestamp grounding, Gemini chunking/retries/fallbacks, CORS, JWT checks |
| `tests/encryption.test.ts` | AES-256-GCM wrap/unwrap, fresh IVs, tamper/AAD rejection, KEK rotation, RLS isolation, fail-closed missing KEK |
| `tests/hardening.test.ts` | JSON content-type enforcement (`415`), prototype-pollution blocking, OAuth deletion freshness, CSP/SRI/headers |
| `tests/legal.test.ts` | Public legal pages, tracker-free verification, honest encryption disclosures |
| `tests/multipage.test.ts` | Page separation, anti-FOUC gates, open-redirect guard, zero `innerHTML`/web storage in page controllers, export integrity |
| `tests/rate-limit.test.ts` | Hourly/daily/global/guest quotas, concurrency lock, 90/100/119/120 min acceptance, 120m+1s & 121 min rejection, fail-closed DB outage |
| `tests/settings.test.ts` | Account deletion security, cascade verification, Settings DOM binding & XSS hygiene |

---

## Current Limitations

- **Pending Live Deployment:** Production Edge Function deployment (`generate-notes` with the 120-minute limit), production `ALLOWED_ORIGINS`, live SMTP/OAuth redirect configuration, and replacement of `REPLACE_WITH_PRODUCTION_DOMAIN` in `index.html` must be completed before public launch.
- **Non-Streaming Generation Progress:** `generate-notes` returns a single HTTP JSON response, so the frontend percentage bar displays a smooth stage-synced estimate rather than server-streamed token progress.
- **Rasterized Math in PDFs:** Equations and non-ASCII text are embedded as high-resolution SVG-to-PNG images in exported PDFs, so those segments are not selectable/searchable text.
- **Offline Dependency Monitoring:** No `package.json` is used; external CDN (`@supabase/supabase-js`) and locally bundled libraries (`jsPDF`, `MathJax`) should be periodically reviewed for security advisories.

---

## Roadmap

- Server-sent streaming progress during long-lecture generation.
- Custom domain email authentication (SPF, DKIM, and DMARC) for improved deliverability.
- Tighter `img-src` Content-Security-Policy domain allowlisting once all avatar and thumbnail hosts are finalized.

---

## Author

**Rupanti Chowdhury**  
GitHub: [@rupanti0408-stack](https://github.com/rupanti0408-stack)
