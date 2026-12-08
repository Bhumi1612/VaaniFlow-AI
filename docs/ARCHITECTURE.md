# VaaniFlow AI — System Architecture

## Overview

VaaniFlow AI decouples low-latency real-time audio streaming from the persistent relational application backend:

1. **Client Audio Pipeline (`src/audio/`)**:
   - Captures mono microphone input via `navigator.mediaDevices.getUserMedia` with echo cancellation, noise suppression, and auto gain control.
   - Runs sample acquisition off the main UI thread inside `public/audio-worklet.js` (`PcmCaptureProcessor`).
   - Resamples device sample rates (e.g., 44.1 kHz / 48 kHz) to 16,000 Hz using `StreamingResampler`, converts Float32 samples to little-endian signed 16-bit PCM (`Int16Array`), and buffers exact 100 ms (1,600-sample / 3,200-byte) frames.

2. **Unified `TranscriptionEngine` Abstraction (`src/engines/`)**:
   - `GeminiLiveEngine` (`src/engines/gemini-engine.ts`): Requests a single-use, short-lived ephemeral token from `/api/live-token` and streams PCM frames directly to `gemini-3.5-transcribe-live` over WebSocket via `@google/genai`.
   - `LocalWhisperEngine` (`src/engines/whisper-engine.ts` + `src/workers/whisper.worker.ts`): Runs `onnx-community/whisper-base` inside a dedicated Web Worker using `@huggingface/transformers` (WebGPU with WASM fallback), an 8 s rolling window, 3 s cadence, silence RMS gating, and LocalAgreement-style prefix stabilization.
   - `SelfHostedEngine` (`src/engines/self-hosted-engine.ts`): Connects via WebSocket to a locally hosted `WhisperLiveKit` server (`ws://localhost:8000/asr`).

3. **Edge Backend & Relational Persistence (`worker/` + `migrations/`)**:
   - Hono HTTP API running on Cloudflare Workers with Cloudflare D1 (SQLite SQL).
   - Anonymous guest sessions stored in `guest_sessions` with SHA-256 hashed tokens and `HttpOnly; SameSite=Lax` cookies.
   - `transcriptions` table preserves `original_text` separately from `edited_text` and enforces optimistic concurrency control via `version`.
   - Ephemeral token endpoint enforces session authentication, CSRF same-origin checks, optional `DEMO_ACCESS_CODE`, per-session sliding-window rate limiting, and atomic daily global budget tracking (`daily_token_usage`).
