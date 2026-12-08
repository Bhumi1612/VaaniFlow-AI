export type EngineType = 'gemini' | 'whisper' | 'self-hosted';
export type TranscriptStatus = 'draft' | 'completed' | 'interrupted';

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  GEMINI_API_KEY?: string;
  DEMO_ACCESS_CODE?: string;
  DAILY_TOKEN_BUDGET?: string;
  GEMINI_LIVE_MODEL?: string;
}

export interface GuestSession {
  id: string;
  token_hash: string;
  created_at: string;
  expires_at: string;
}

export interface TranscriptionRecord {
  id: string;
  session_id: string;
  title: string;
  original_text: string;
  edited_text: string | null;
  engine: EngineType;
  duration_ms: number;
  status: TranscriptStatus;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface AppVariables {
  session: GuestSession;
}

export interface EphemeralTokenResult {
  token: string;
  model: string;
  expiresAt: string;
}

export interface GeminiTokenService {
  createEphemeralToken(params: {
    apiKey: string;
    model: string;
  }): Promise<EphemeralTokenResult>;
}
