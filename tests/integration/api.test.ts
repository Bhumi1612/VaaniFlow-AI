import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../worker/app';
import type { Env, GeminiTokenService } from '../../worker/types';
import { createTestD1Database } from './d1-sqlite-shim';

function extractSessionCookie(setCookieHeader: string | null): string {
  if (!setCookieHeader) return '';
  return setCookieHeader.split(';')[0];
}

describe('VaaniFlow API Integration (Hono + SQLite D1)', () => {
  let db: D1Database;
  let env: Env;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    db = createTestD1Database();
    env = {
      DB: db,
      GEMINI_API_KEY: 'test-gemini-secret-key',
      DAILY_TOKEN_BUDGET: '2',
      GEMINI_LIVE_MODEL: 'gemini-3.5-transcribe-live',
    };

    const mockTokenService: GeminiTokenService = {
      async createEphemeralToken({ model }) {
        return {
          token: 'auth_tokens/ephemeral-mock-123',
          model,
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
        };
      },
    };

    app = createApp({ tokenService: mockTokenService });
  });

  it('reports health status and database connectivity', async () => {
    const res = await app.request('http://localhost/api/health', {}, env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; database: string };
    expect(body.status).toBe('ok');
    expect(body.database).toBe('connected');
  });

  it('rejects unauthenticated requests and cross-origin mutations', async () => {
    const unauth = await app.request('http://localhost/api/transcriptions', {}, env);
    expect(unauth.status).toBe(401);

    const csrf = await app.request(
      'http://localhost/api/session',
      {
        method: 'POST',
        headers: { Origin: 'https://malicious.example' },
      },
      env
    );
    expect(csrf.status).toBe(403);
  });

  it('supports full CRUD, search, ownership isolation, and optimistic concurrency', async () => {
    // Session A
    const sessionARes = await app.request(
      'http://localhost/api/session',
      { method: 'POST', headers: { Origin: 'http://localhost' } },
      env
    );
    expect(sessionARes.status).toBe(201);
    const cookieA = extractSessionCookie(sessionARes.headers.get('set-cookie'));
    expect(cookieA).toContain('vaaniflow_session=');

    // Session B
    const sessionBRes = await app.request(
      'http://localhost/api/session',
      { method: 'POST', headers: { Origin: 'http://localhost' } },
      env
    );
    const cookieB = extractSessionCookie(sessionBRes.headers.get('set-cookie'));

    // Create draft in Session A
    const createRes = await app.request(
      'http://localhost/api/transcriptions',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieA,
          Origin: 'http://localhost',
        },
        body: JSON.stringify({
          title: 'Client Standup',
          original_text: 'Actually कल हमारी client meeting है।',
          engine: 'gemini',
          duration_ms: 4200,
          status: 'completed',
        }),
      },
      env
    );
    expect(createRes.status).toBe(201);
    const { transcription: created } = (await createRes.json()) as {
      transcription: { id: string; version: number; original_text: string };
    };
    expect(created.version).toBe(1);

    // Ownership isolation: Session B cannot read or delete Session A's record
    const forbiddenRead = await app.request(
      `http://localhost/api/transcriptions/${created.id}`,
      { headers: { Cookie: cookieB } },
      env
    );
    expect(forbiddenRead.status).toBe(404);

    // Search in Session A
    const searchRes = await app.request(
      'http://localhost/api/transcriptions?q=client',
      { headers: { Cookie: cookieA } },
      env
    );
    expect(searchRes.status).toBe(200);
    const searchBody = (await searchRes.json()) as { transcriptions: unknown[]; total: number };
    expect(searchBody.total).toBe(1);

    // Update v1 -> v2
    const patch1 = await app.request(
      `http://localhost/api/transcriptions/${created.id}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieA,
          Origin: 'http://localhost',
        },
        body: JSON.stringify({
          edited_text: 'Actually कल हमारी client meeting है, presentation ready रखना।',
          expected_version: 1,
        }),
      },
      env
    );
    expect(patch1.status).toBe(200);
    const { transcription: updated } = (await patch1.json()) as {
      transcription: { version: number; original_text: string; edited_text: string };
    };
    expect(updated.version).toBe(2);
    expect(updated.original_text).toBe('Actually कल हमारी client meeting है।');

    // Stale version conflict (sending expected_version: 1 when DB is at 2)
    const stalePatch = await app.request(
      `http://localhost/api/transcriptions/${created.id}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieA,
          Origin: 'http://localhost',
        },
        body: JSON.stringify({
          title: 'Stale overwrite attempt',
          expected_version: 1,
        }),
      },
      env
    );
    expect(stalePatch.status).toBe(409);

    // Delete
    const delRes = await app.request(
      `http://localhost/api/transcriptions/${created.id}`,
      {
        method: 'DELETE',
        headers: { Cookie: cookieA, Origin: 'http://localhost' },
      },
      env
    );
    expect(delRes.status).toBe(200);

    const afterDelete = await app.request(
      `http://localhost/api/transcriptions/${created.id}`,
      { headers: { Cookie: cookieA } },
      env
    );
    expect(afterDelete.status).toBe(404);
  });

  it('enforces demo access code and daily token budget on /api/live-token', async () => {
    env.DEMO_ACCESS_CODE = 'procucev-2026';

    const sessionRes = await app.request(
      'http://localhost/api/session',
      { method: 'POST', headers: { Origin: 'http://localhost' } },
      env
    );
    const cookie = extractSessionCookie(sessionRes.headers.get('set-cookie'));

    // Wrong code -> 403
    const badCode = await app.request(
      'http://localhost/api/live-token',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
          Origin: 'http://localhost',
        },
        body: JSON.stringify({ demoCode: 'wrong' }),
      },
      env
    );
    expect(badCode.status).toBe(403);

    // Valid requests up to budget (2)
    for (let i = 0; i < 2; i++) {
      const ok = await app.request(
        'http://localhost/api/live-token',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: cookie,
            Origin: 'http://localhost',
          },
          body: JSON.stringify({ demoCode: 'procucev-2026' }),
        },
        env
      );
      expect(ok.status).toBe(200);
      const data = (await ok.json()) as { token: string; model: string };
      expect(data.token).toBe('auth_tokens/ephemeral-mock-123');
    }

    // 3rd request exceeds DAILY_TOKEN_BUDGET=2 -> 429
    const overBudget = await app.request(
      'http://localhost/api/live-token',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
          Origin: 'http://localhost',
        },
        body: JSON.stringify({ demoCode: 'procucev-2026' }),
      },
      env
    );
    expect(overBudget.status).toBe(429);
  });
});
