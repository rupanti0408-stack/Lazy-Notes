# Lazy Notes

**Stay Lazy, Learn Smart.**

Lazy Notes is an AI-powered educational web application that transforms YouTube lectures, tutorials, and educational videos into structured study notes, transcript-grounded clickable timestamps, and multi-page downloadable PDFs.

- **Frontend:** Semantic HTML5, CSS3 (Light/Dark themes, responsive design), Vanilla JavaScript, Supabase JS SDK, and jsPDF.
- **Backend:** Supabase Edge Functions (TypeScript / Deno), Supadata YouTube Transcript API, YouTube oEmbed metadata, and Google Gemini API (`gemini-2.5-flash`).

> **Current Phase (Phase 2):** Stateless Supabase Edge Functions + Gemini AI + client-side PDF generation. PostgreSQL tables, Supabase Auth, Supabase Storage, and payments are deferred to Phase 3.

---

## Project Structure

```text
LazyNotes/
├── index.html                        # Semantic HTML5 UI + Supabase JS SDK & jsPDF CDN
├── css/
│   └── style.css                     # Design tokens, responsive grid, dark theme & print CSS
├── js/
│   ├── script.js                     # UI controller, validation, safe DOM rendering & state
│   ├── supabase-client.js            # Supabase SDK wrapper (public URL & publishable key only)
│   └── pdf-generator.js              # Client-side multi-page A4 PDF generator (jsPDF)
├── assets/
│   ├── icons/favicon.svg
│   └── images/fallback-thumb.svg
├── supabase/
│   ├── config.toml                   # Edge Function settings & JWT authorization policy
│   └── functions/
│       ├── validate-url/
│       │   └── index.ts              # YouTube URL validation & videoId extraction endpoint
│       ├── generate-notes/
│       │   └── index.ts              # Transcript -> Gemini -> Grounded JSON pipeline
│       └── _shared/
│           ├── cors.ts               # Origin-restricted CORS & security headers
│           ├── rate-limit.ts         # Per-IP sliding-window guard & body size limits
│           ├── validators.ts         # YouTube URL validator & AI/timestamp grounding validator
│           ├── transcript.ts         # Supadata transcript fetcher, cleaner & chunker
│           ├── prompts.ts            # Prompt-injection-hardened prompts & Gemini JSON schema
│           ├── gemini.ts             # Gemini REST client & long-video map-reduce synthesizer
│           └── types.ts              # Shared TypeScript interfaces
├── tests/
│   └── backend.test.ts               # Automated mocked unit & contract tests
├── .env.example                      # Environment & secrets template (no real keys)
├── .gitignore                        # Excludes .env, supabase/.env.local, .temp, etc.
└── README.md
```

---

## Backend Setup & Deployment (Supabase)

### 1. Prerequisites
- A [Supabase](https://supabase.com) project (Free tier works).
- A **Google Gemini API key** from [Google AI Studio](https://aistudio.google.com/apikey).
- A **Supadata API key** (free tier ~100 req/month) from [Supadata](https://supadata.ai).
- [Supabase CLI](https://supabase.com/docs/guides/cli) (`npx supabase` or global install).

### 2. Link Your Supabase Project & Set Secrets
Never hardcode API keys in code. Store all private keys as **Supabase Edge Function Secrets**:

```bash
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF

npx supabase secrets set GEMINI_API_KEY="your_gemini_api_key"
npx supabase secrets set SUPADATA_API_KEY="your_supadata_api_key"
npx supabase secrets set ALLOWED_ORIGINS="http://localhost:8000,https://your-production-domain.com"
```

### 3. Deploy the Edge Functions
```bash
npx supabase functions deploy validate-url
npx supabase functions deploy generate-notes
```

### 4. Configure the Frontend (`js/supabase-client.js`)
Open `js/supabase-client.js` and replace the two public placeholders with your Supabase project's **public** values (found in **Project Settings → API**):

```js
const DEFAULT_CONFIG = {
  SUPABASE_URL: 'https://YOUR_PROJECT_REF.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY'
};
```

> **Security Reminder:** Only the public `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (or `ANON_KEY`) belong in frontend code. Never expose `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, or `SUPADATA_API_KEY` to the browser.

### 5. Run the Frontend Locally
```bash
python -m http.server 8000
```
Open `http://localhost:8000` in your browser.

---

## Authorization & Security Policy

- **Pre-Auth Edge Function Policy (`supabase/config.toml`):** Both `validate-url` and `generate-notes` currently set `verify_jwt = false` because Supabase Auth is deferred until Phase 3.
- **Abuse & Prompt-Injection Controls:**
  - Strict CORS origin allowlist (`ALLOWED_ORIGINS`).
  - Strict JSON payload size cap (`2 KB` on `validate-url`, `4 KB` on `generate-notes`).
  - Strict YouTube host allowlist and 11-character video ID regex.
  - Per-IP sliding-window rate limiting (`RATE_LIMIT_MAX_REQUESTS`, default `10` req/min per warm isolate).
  - Transcript wrapped inside `<UNTRUSTED_TRANSCRIPT>` delimiters with system-level anti-injection rules.
  - Server-side JSON schema validation + strict timestamp grounding against real transcript segments.
  - Frontend renders all AI text strictly via DOM `textContent` (zero `innerHTML`).

---

## Testing

### 1. Automated Mocked Unit & Contract Tests (No Live API Keys Required)
Validates URL parsing, Supadata transcript parsing/error mapping, timestamp grounding, long-video chunking, Gemini JSON schema error handling, timeouts, CORS, rate limiting, payload size guards, and frontend DOM bindings:

```bash
node --test tests/backend.test.ts
```

### 2. Live Integration Testing (Requires Deployed Edge Functions & Real Secrets)
Once secrets are set and functions are deployed (or served locally via `npx supabase functions serve --env-file supabase/.env.local`):

1. **Validate URL (`validate-url`):**
   ```bash
   curl -X POST "https://YOUR_PROJECT_REF.supabase.co/functions/v1/validate-url" \
     -H "Content-Type: application/json" \
     -H "apikey: YOUR_SUPABASE_PUBLISHABLE_KEY" \
     -d '{"url":"https://www.youtube.com/watch?v=aircAruvnKk"}'
   ```
2. **Generate Study Notes (`generate-notes`):**
   ```bash
   curl -X POST "https://YOUR_PROJECT_REF.supabase.co/functions/v1/generate-notes" \
     -H "Content-Type: application/json" \
     -H "apikey: YOUR_SUPABASE_PUBLISHABLE_KEY" \
     -d '{"url":"https://www.youtube.com/watch?v=aircAruvnKk"}'
   ```
3. **Unavailable Transcript Test:** Submit a video with captions disabled and confirm HTTP `422` with `TRANSCRIPT_UNAVAILABLE`.
4. **End-to-End Frontend + PDF Test:** Open `http://localhost:8000`, click a sample lecture pill, verify live notes & clickable timestamps render, and click **Download PDF** to verify the multi-page jsPDF download.
