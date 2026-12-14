# AI Smart Interview Assistant

Full-stack AI mock interview studio built with **React 19**, **Vite**, **Tailwind CSS 4**, **Express**, **Firebase Auth + Firestore**, and **Google Gemini** (`@google/genai`, server-side only).

## Features

- **7 Preset Tracks + Custom Track**: Software Engineering, Machine Learning, Product Management, Frontend, Cloud/DevOps, Data Analytics, Security, or any custom domain.
- **Configurable Mock Sessions**: 3–8 questions, Easy (90s) / Medium (120s) / Hard (180s) timers or untimed mode, adaptive follow-up questions (max 1 per base question, 60s), and multi-locale speech recognition (`en-US`, `en-GB`, `en-IN`, `es-ES`, `fr-FR`, `de-DE`, `ja-JP`).
- **Pre-Interview Device Check & Text-Only Mode**: Live camera preview, microphone volume meter, speaker test, browser voice picker, and one-click text-only mode (for Firefox/Safari or quiet environments).
- **Resilient Speech Capture & Delivery Analytics**: Preserves transcripts across Chrome recognition restarts and manual edits, tracks WPM (120–160 WPM target range), speaking time, longest pause, and real-time client-side filler hints.
- **Non-Blocking Rubric v2 Scoring**: Evaluates answers asynchronously in the background (concurrency 2, retry with backoff) across 5 weighted dimensions (`relevance`, `technicalAccuracy`, `structure`, `communication`, `impact`), with model answer outlines and improved answer rewrites.
- **Resume & JD Awareness**: Optional PDF/text resume upload (max 2 MB) parsed into a concise summary (optionally saved to your profile) and JD keyword coverage analysis on the report.
- **Practice Loop & Personalised Study Plan**: Dashboard track averages, weakest skills, streak, goal score, one-click `"Retry weakest questions"`, and printable/copyable 24h / 48h / 1-week study plans.
- **Privacy & User Data Controls**: Video stays strictly inside your browser (optional `face-api.js` analysis is lazy-loaded only when toggled on), plus per-interview deletion, full data deletion, and JSON export.

## Architecture

```text
+---------------------------------------------------------------+
| Browser (React 19 + Vite + Tailwind 4)                        |
| - Web Speech API (STT + TTS with watchdogs & voice picker)    |
| - Optional lazy-loaded face-api.js (local video, never sent)  |
| - Firebase Auth (Google) + Firestore SDK + optional App Check |
+-------------------------------+-------------------------------+
                                | HTTPS (Bearer ID token + App Check)
                                v
+---------------------------------------------------------------+
| Express Server (server.ts -> dist-server/server.js)           |
| - Helmet CSP + express-rate-limit + per-user daily AI quota   |
| - JWKS Firebase ID token verification (jose)                  |
| - Zod request validation + tagged prompt-injection guards     |
| - HMAC-SHA256 evaluation & completion signing                 |
| - Firestore REST helpers (recursive delete, export, quota)    |
+-------------------------------+-------------------------------+
                                | Server-side GEMINI_API_KEY
                                v
+---------------------------------------------------------------+
| Google Gemini API (@google/genai) + Cloud Firestore           |
+---------------------------------------------------------------+
```

## Environment Variables

Copy `.env.example` to `.env` for local development:

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Yes | — | Server-side Gemini API key (never exposed to browser) |
| `GEMINI_MODEL` | No | `gemini-3.5-flash-lite` | Gemini model ID used for question generation, evaluation, follow-ups, and resume parsing |
| `EVALUATION_SIGNING_SECRET` | Recommended | Ephemeral per-boot secret | 32+ byte random secret for HMAC-SHA256 verification of evaluations and completion scores |
| `DAILY_AI_QUOTA_LIMIT` | No | `60` | Max daily AI requests per user (stored in Firestore `usage/{uid_YYYYMMDD}`) |
| `APP_URL` | No | `http://localhost:3000` | Public origin URL of the deployment |
| `VITE_FIREBASE_APP_CHECK_SITE_KEY` | Optional | — | reCAPTCHA v3 site key to enable Firebase App Check in the browser |
| `REQUIRE_APP_CHECK` | Optional | `false` | Set to `true` to enforce valid `X-Firebase-AppCheck` tokens on `/api/*` |
| `PORT` | No | `3000` | Port for the production server |

## Local Setup & Commands

```bash
npm install
npm run dev          # Express + Vite dev server on port 3000
npm run lint         # tsc --noEmit && eslint . --max-warnings=0 (includes firestore.rules)
npm test             # Vitest unit tests
npm run build:all    # Build Vite client (dist/) + esbuild server (dist-server/server.js)
npm start            # Run production server from dist-server/server.js
```

## Firestore Data Model & Security Notes

- `users/{uid}` — Profile preferences (`displayName`, `photoURL`, `goalScore`, `savedResumeSummary`).
- `interviews/{id}` — Interview metadata, settings, questions list, status (`pending` | `completed`), `overallScore`, and `completionSignature`.
- `interviews/{id}/answers/{questionId}` — Per-question `text`, `metrics` (delivery + optional camera summary), `evaluation` (Rubric v2), `evaluationSignature`, `status`, and `updatedAt`. Legacy interviews with embedded `questions[].answer` and `questions[].evaluation` remain readable.
- `usage/{uid_YYYYMMDD}` — Per-user daily AI request counter (monotonic increment only).

### Starter Tier Signing Fallback vs. User-Owned GCP Admin SDK

On AI Studio Starter Tier Firebase projects, server-side IAM credentials for `firebase-admin` are not available. To prevent score forgery without Admin SDK:

1. `/api/evaluate` computes the weighted Rubric v2 score server-side and returns an HMAC-SHA256 `signature` bound to `(uid, interviewId, questionId, canonicalEvaluation)`.
2. `/api/interviews/:id/complete` verifies every answer signature before computing `overallScore` and returning a signed `completionSignature`.
3. `/api/interviews/:id/verify` verifies stored signatures when opening a scorecard and flags any tampered scores.

If you deploy on your own Google Cloud / Firebase project with a service account, you can upgrade to `firebase-admin` to write `evaluation`, `overallScore`, and `status: "completed"` directly from the server and lock those fields to read-only for clients in `firestore.rules`.

### Production Operations Checklist

- **Restrict Firebase Web API Key**: In Google Cloud Console -> APIs & Services -> Credentials, restrict your Firebase browser API key to your production HTTP referrers and required Firebase APIs.
- **Enable App Check**: Provision a reCAPTCHA v3 key in Firebase Console -> App Check, set `VITE_FIREBASE_APP_CHECK_SITE_KEY` at build time, and enable `REQUIRE_APP_CHECK=true` on the server.
- **Persistent Signing Secret**: Set a stable `EVALUATION_SIGNING_SECRET` across restarts and replicas.
- **Multi-Instance Rate Limiting**: The built-in `express-rate-limit` store is in-memory per process. For horizontally scaled deployments, attach a Redis store (such as `rate-limit-redis`).

## Docker Deployment

```bash
docker build -t ai-smart-interview-assistant .
docker run -p 3000:3000 \
  -e GEMINI_API_KEY="your-key" \
  -e EVALUATION_SIGNING_SECRET="your-32-byte-secret" \
  ai-smart-interview-assistant
```

## Browser Speech Troubleshooting

- **Chrome / Edge**: Full Web Speech API support. If microphone capture drops on silence or network hiccups, the app automatically preserves prior speech and offers instant manual text editing.
- **Firefox / Safari**: Web Speech API support is limited or unavailable. Enable **Text-only mode** on the pre-interview device check screen to practice with full AI evaluation and study plans without a microphone.

## Privacy Statement

- Webcam video is processed exclusively inside your browser; no video frames or images are uploaded or stored.
- Optional face-in-frame metrics use self-hosted `face-api.js` weights under `/public/models` and are only loaded when you turn on **Camera analysis (optional)**.
- Written answer transcripts and optional uploaded resume text/PDFs are sent over HTTPS to the server and evaluated using Google Gemini.
- You can delete individual interviews from **History** or export / permanently delete all your data from **Settings** in the navigation bar.
