-- VaaniFlow AI initial D1 relational schema
-- Guest sessions + transcriptions with separate original/edited text and optimistic locking

CREATE TABLE IF NOT EXISTS guest_sessions (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS transcriptions (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES guest_sessions(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT 'Untitled session',
    original_text TEXT NOT NULL DEFAULT '',
    edited_text TEXT,
    engine TEXT NOT NULL CHECK (engine IN ('gemini', 'whisper', 'self-hosted')),
    duration_ms INTEGER NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'completed', 'interrupted')),
    version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_transcripts_session_date
ON transcriptions(session_id, created_at DESC);

-- Daily rate / budget counters for ephemeral token abuse protection
CREATE TABLE IF NOT EXISTS daily_token_usage (
    usage_date TEXT PRIMARY KEY,
    token_count INTEGER NOT NULL DEFAULT 0 CHECK (token_count >= 0),
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
