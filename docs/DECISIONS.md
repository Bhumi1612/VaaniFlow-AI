# Engineering & Architecture Decisions

## 1. Ephemeral Token Direct Streaming vs. Backend Audio Proxy
- **Decision**: Issue short-lived (`uses: 1`, 5-minute TTL) Gemini ephemeral tokens from `POST /api/live-token` and stream audio directly from browser to Gemini Live.
- **Why**: Avoids double-hopping 32 KB/s audio streams through Cloudflare Worker memory/CPU limits while keeping `GEMINI_API_KEY` strictly in Worker secrets.

## 2. Dual-Engine Architecture (Cloud + On-Device Open Source)
- **Decision**: Implement both `GeminiLiveEngine` and `LocalWhisperEngine` behind a single `TranscriptionEngine` interface, plus an optional `SelfHostedEngine` for WhisperLiveKit.
- **Why**: Gives recruiters instant zero-download cloud evaluation alongside privacy-preserving offline/open-source Whisper inference.

## 3. Cloudflare D1 over Self-Managed PostgreSQL
- **Decision**: Use Cloudflare D1 (SQLite-based relational SQL) with `migrations/0001_initial.sql`.
- **Why**: Zero cold-start sleep, zero monthly cost within free-tier limits, and single-command deployment alongside the Hono Worker and Vite SPA.

## 4. Separate `original_text` and `edited_text` with Optimistic Locking
- **Decision**: Store AI output in `original_text`, user edits in `edited_text`, and guard updates with `WHERE id = ? AND session_id = ? AND version = ?`.
- **Why**: Lets users restore the unedited AI transcript at any time, provides ground-truth comparison for evaluation, and prevents stale autosaves from overwriting newer edits.

## 5. Technologies Deliberately Avoided
- Kubernetes, Redis, Kafka, multiple microservices, LangChain, vector databases, Next.js SSR, and relying solely on the browser `SpeechRecognition` API.
