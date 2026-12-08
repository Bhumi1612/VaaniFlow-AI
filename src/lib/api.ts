import type { EngineId } from '@/engines/types';

export type TranscriptStatus = 'draft' | 'completed' | 'interrupted';

export interface TranscriptionDto {
  id: string;
  session_id: string;
  title: string;
  original_text: string;
  edited_text: string | null;
  engine: EngineId;
  duration_ms: number;
  status: TranscriptStatus;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface SessionStatusDto {
  authenticated?: boolean;
  sessionId: string | null;
  cloudAvailable: boolean;
  requiresDemoCode: boolean;
  model: string;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly currentVersion?: number
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function parseResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let code = 'API_ERROR';
    let message = `Request failed (${res.status})`;
    let currentVersion: number | undefined;
    try {
      const data = (await res.json()) as {
        error?: { code?: string; message?: string; currentVersion?: number };
      };
      if (data?.error?.code) code = data.error.code;
      if (data?.error?.message) message = data.error.message;
      if (typeof data?.error?.currentVersion === 'number') {
        currentVersion = data.error.currentVersion;
      }
    } catch {
      // Ignore parse failures
    }
    throw new ApiError(res.status, code, message, currentVersion);
  }
  return (await res.json()) as T;
}

export async function ensureGuestSession(): Promise<SessionStatusDto> {
  const res = await fetch('/api/session', {
    method: 'POST',
    credentials: 'same-origin',
  });
  return parseResponse<SessionStatusDto>(res);
}

export async function listTranscriptions(params?: {
  q?: string;
  engine?: EngineId;
  status?: TranscriptStatus;
  limit?: number;
  offset?: number;
}): Promise<{ transcriptions: TranscriptionDto[]; total: number }> {
  const search = new URLSearchParams();
  if (params?.q) search.set('q', params.q);
  if (params?.engine) search.set('engine', params.engine);
  if (params?.status) search.set('status', params.status);
  if (params?.limit !== undefined) search.set('limit', String(params.limit));
  if (params?.offset !== undefined) search.set('offset', String(params.offset));

  const queryStr = search.toString();
  const res = await fetch(`/api/transcriptions${queryStr ? `?${queryStr}` : ''}`, {
    credentials: 'same-origin',
  });
  return parseResponse<{ transcriptions: TranscriptionDto[]; total: number }>(res);
}

export async function createTranscription(payload: {
  title?: string;
  original_text?: string;
  edited_text?: string | null;
  engine: EngineId;
  duration_ms?: number;
  status?: TranscriptStatus;
}): Promise<TranscriptionDto> {
  const res = await fetch('/api/transcriptions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(payload),
  });
  const data = await parseResponse<{ transcription: TranscriptionDto }>(res);
  return data.transcription;
}

export async function getTranscription(id: string): Promise<TranscriptionDto> {
  const res = await fetch(`/api/transcriptions/${encodeURIComponent(id)}`, {
    credentials: 'same-origin',
  });
  const data = await parseResponse<{ transcription: TranscriptionDto }>(res);
  return data.transcription;
}

export async function updateTranscription(
  id: string,
  payload: {
    title?: string;
    original_text?: string;
    edited_text?: string | null;
    duration_ms?: number;
    status?: TranscriptStatus;
    expected_version: number;
  }
): Promise<TranscriptionDto> {
  const res = await fetch(`/api/transcriptions/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(payload),
  });
  const data = await parseResponse<{ transcription: TranscriptionDto }>(res);
  return data.transcription;
}

export async function deleteTranscription(id: string): Promise<void> {
  const res = await fetch(`/api/transcriptions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  });
  await parseResponse<{ deleted: boolean }>(res);
}
