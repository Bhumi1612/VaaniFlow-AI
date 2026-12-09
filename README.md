# VaaniFlow AI

> **Real-time multilingual transcription built for the way India speaks.**

VaaniFlow AI is a production-quality real-time Hindi + English code-switching speech-to-text SaaS workspace built on **React + TypeScript + Vite**, **Tailwind CSS**, **Hono on Cloudflare Workers**, **Cloudflare D1**, **Gemini 3.5 Transcribe Live**, and on-device **Whisper (`@huggingface/transformers`)**.

## Key Features
- **Code-Switching Live Transcription**: Preserves mixed Hindi (Devanagari) and English within the same sentence without translating (`"Actually कल हमारी client meeting है, so please presentation ready रखना।"`).
- **Dual-Engine + Self-Hosted Architecture**:
  - **Cloud Engine (`GeminiLiveEngine`)**: Streaming WebSocket transcription via `gemini-3.5-transcribe-live` using short-lived server-issued ephemeral tokens.
  - **Local Open-Source Engine (`LocalWhisperEngine`)**: 100% on-device Whisper inference inside a Web Worker (`WebGPU` with `WASM` fallback), rolling 8s context window, silence gating, and prefix stabilization.
  - **Self-Hosted Engine (`SelfHostedEngine`)**: Optional WebSocket adapter for a locally deployed `WhisperLiveKit` Python server.
- **AudioWorklet + 16 kHz PCM16 Pipeline**: Off-main-thread microphone capture, streaming sample-rate conversion (`StreamingResampler`), 100 ms (1,600-sample) Int16 frames, and live audio waveform visualization.
- **Persistent Relational History (Cloudflare D1)**: Anonymous `HttpOnly` guest sessions, separate `original_text` and `edited_text` columns, optimistic concurrency locking (`version`), search, TXT/SRT export, and CRUD operations.
- **Security First**: `GEMINI_API_KEY` stays strictly in Cloudflare Worker secrets, CSRF same-origin enforcement, Zod validation, prepared SQL queries, per-session rate limiting, and atomic daily token budget protection.
## Prerequisites

Before setting up VaaniFlow AI, ensure you have:

- Node.js and npm installed.
- Git installed.
- A Google AI Studio API key for Gemini Live transcription.
- A Cloudflare account for remote D1 database and deployment.

For optional self-hosted WhisperLiveKit:
- Python and pip installed.

## Environment Variables

Configure the following variables in your `.dev.vars` file:

| Variable | Description | Default |
|---|---|---|
| `GEMINI_API_KEY` | Google AI Studio API key | Required for Gemini |
| `DEMO_ACCESS_CODE` | Optional access code for the demo | Empty (open access) |
| `DAILY_TOKEN_BUDGET` | Daily global ephemeral token budget | `200` |
| `GEMINI_LIVE_MODEL` | Gemini Live transcription model | `gemini-3.5-transcribe-live` |

Never commit `.dev.vars` or expose API keys in client-side code.

## Project Structure
- `src/` — React + TypeScript UI, AudioWorklet capture/resampling, transcription engines, Whisper Web Worker, hooks
- `worker/` — Hono REST API, auth/CSRF/rate-limit middleware, D1 repositories, Gemini ephemeral token service
- `migrations/` — Cloudflare D1 SQL migrations (`0001_initial.sql`)
- `benchmarks/` — 30-utterance multilingual reference suite and WER/CER/RTF evaluator
- `tests/` — Unit (`tests/unit`), D1/SQLite integration (`tests/integration`), and Playwright E2E (`tests/e2e`) suites
- `docs/` — Architecture, engineering decisions, and benchmark methodology

## Local Development

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure local secrets**
   ```bash
   cp .dev.vars.example .dev.vars
   # Add your Google AI Studio GEMINI_API_KEY to .dev.vars
   ```

3. **Apply local D1 migration**
   ```bash
   npm run db:migrate:local
   ```

4. **Start dev server**
   ```bash
   npm run dev
   ```
## Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the local development server |
| `npm run build` | Type-check and build the application |
| `npm run preview` | Preview the production build |
| `npm run deploy` | Build and deploy to Cloudflare |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Run TypeScript checks |
| `npm test` | Run unit tests using Vitest |
| `npm run test:watch` | Run tests in watch mode |
| `npm run test:e2e` | Run Playwright end-to-end tests |
| `npm run benchmark` | Evaluate transcription benchmarks |
| `npm run db:migrate:local` | Apply local D1 migrations |
| `npm run db:migrate:remote` | Apply remote D1 migrations |
## Testing & Verification
```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run benchmark
```

For browser E2E tests (runs against a deterministic mock engine so no live Gemini quota is consumed):
```bash
npx playwright install chromium
npm run test:e2e
```

## Cloudflare Deployment
```bash
npx wrangler login
npx wrangler d1 create vaaniflow-db
# Update database_id in wrangler.jsonc
npx wrangler secret put GEMINI_API_KEY
npm run db:migrate:remote
npm run deploy
```

## Optional Self-Hosted WhisperLiveKit Setup
```bash
pip install whisperlivekit faster-whisper
wlk --model base --backend faster-whisper --backend-policy localagreement --language auto
```
Then select **Self-Hosted** in VaaniFlow Settings (`ws://localhost:8000/asr`).
