import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import type { AppVariables, Env } from '../types';
import { generateSessionToken, sha256Hex } from '../lib/crypto';
import { SessionRepository } from '../repositories/session-repository';
import {
  clearSessionCookie,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  setSessionCookie,
} from '../middleware/auth';

export function createSessionRoutes(): Hono<{ Bindings: Env; Variables: AppVariables }> {
  const router = new Hono<{ Bindings: Env; Variables: AppVariables }>();

  /**
   * Returns current session status and safe client feature flags (never exposes secrets).
   */
  router.get('/', async (c) => {
    const rawToken = getCookie(c, SESSION_COOKIE_NAME);
    let sessionId: string | null = null;

    if (rawToken && rawToken.length >= 32) {
      const repo = new SessionRepository(c.env.DB);
      const tokenHash = await sha256Hex(rawToken);
      const existing = await repo.findValidByTokenHash(tokenHash);
      if (existing) {
        sessionId = existing.id;
      }
    }

    return c.json({
      authenticated: sessionId !== null,
      sessionId,
      cloudAvailable: Boolean(c.env.GEMINI_API_KEY && c.env.GEMINI_API_KEY.trim().length > 0),
      requiresDemoCode: Boolean(c.env.DEMO_ACCESS_CODE && c.env.DEMO_ACCESS_CODE.trim().length > 0),
      model: c.env.GEMINI_LIVE_MODEL || 'gemini-3.5-transcribe-live',
    });
  });

  /**
   * Creates or restores an anonymous guest session with an HttpOnly cookie.
   */
  router.post('/', async (c) => {
    const repo = new SessionRepository(c.env.DB);
    const existingRaw = getCookie(c, SESSION_COOKIE_NAME);

    if (existingRaw && existingRaw.length >= 32) {
      const existingHash = await sha256Hex(existingRaw);
      const existing = await repo.findValidByTokenHash(existingHash);
      if (existing) {
        setSessionCookie(c, existingRaw);
        return c.json({
          sessionId: existing.id,
          expiresAt: existing.expires_at,
          cloudAvailable: Boolean(c.env.GEMINI_API_KEY && c.env.GEMINI_API_KEY.trim().length > 0),
          requiresDemoCode: Boolean(
            c.env.DEMO_ACCESS_CODE && c.env.DEMO_ACCESS_CODE.trim().length > 0
          ),
          model: c.env.GEMINI_LIVE_MODEL || 'gemini-3.5-transcribe-live',
        });
      }
    }

    const rawToken = generateSessionToken(32);
    const tokenHash = await sha256Hex(rawToken);
    const sessionId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000)
      .toISOString()
      .replace('T', ' ')
      .slice(0, 19);

    const created = await repo.create({
      id: sessionId,
      tokenHash,
      expiresAt,
    });

    setSessionCookie(c, rawToken);

    return c.json(
      {
        sessionId: created.id,
        expiresAt: created.expires_at,
        cloudAvailable: Boolean(c.env.GEMINI_API_KEY && c.env.GEMINI_API_KEY.trim().length > 0),
        requiresDemoCode: Boolean(
          c.env.DEMO_ACCESS_CODE && c.env.DEMO_ACCESS_CODE.trim().length > 0
        ),
        model: c.env.GEMINI_LIVE_MODEL || 'gemini-3.5-transcribe-live',
      },
      201
    );
  });

  router.delete('/', (c) => {
    clearSessionCookie(c);
    return c.json({ ok: true });
  });

  return router;
}
