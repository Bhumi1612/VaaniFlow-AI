# Benchmarks & Evaluation Methodology

## Dataset (`benchmarks/references.json`)
30 test utterances spanning five evaluation categories:
- English only: 5
- Hindi only: 5
- Mixed Hindi + English (code-switching): 12
- Background noise: 4
- Numbers and technical terms: 4

## Metrics (`benchmarks/metrics.ts`)
- **Word Error Rate (WER)**: `(S + D + I) / N * 100` after Unicode NFC normalization and punctuation/case normalization.
- **Character Error Rate (CER)**: Character-level edit distance rate (helpful for Devanagari script fidelity).
- **Real-Time Factor (RTF)**: `processing_ms / audio_duration_ms`. Values `< 1.0` indicate faster-than-real-time inference.

## Running the Evaluator
```bash
npm run benchmark
```
Place recorded engine outputs in `benchmarks/predictions.json` (each entry with `id`, `engine`, `hypothesis`, and optional `processingMs`/`audioDurationMs`) and run `npm run benchmark` to update `benchmarks/results.json`.

## Engineering Targets
- First interim text (Cloud Gemini): `< 1.5 s`
- Finalized text after speech end: `< 2.0 s`
- Warm local Whisper RTF: `< 1.0`
- Zero loss of confirmed transcript segments on normal stop or unexpected disconnect
