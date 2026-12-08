import type { Context, Next } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { AppVariables, Env } from '../types';
import { sha256Hex } from '../lib/crypto';
import { SessionRepository } from '../repositories/session-repository';

export const SESSION_COOKIE_NAME = 'vaaniflow_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

export function isHttpsRequest(c: Context): boolean {
  const proto = c.req.header('x-forwarded-proto');
  if (proto) {
    return proto.split(',')[0].trim().toLowerCase() === 'https';
  }
  try {
    return new URL(c.req.url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function setSessionCookie(c: Context, rawToken: string): void {
  setCookie(c, SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: isHttpsRequest(c),
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE_NAME, {
    path: '/',
  });
}

/**
 * Verifies same-origin on state-changing API requests to protect cookie-authenticated endpoints against CSRF.
 */
export async function csrfSameOriginMiddleware(
  c: Context<{ Bindings: Env; Variables: AppVariables }>,
  next: Next
) {
  const method = c.req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next();
  }

  const reqHost = new URL(c.req.url).host;
  const origin = c.req.header('origin');

  if (origin) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== reqHost) {
        return c.json(
          { error: { code: 'FORBIDDEN_ORIGIN', message: 'Cross-origin mutation rejected' } },
          403
        );
      }
    } catch {
      return c.json(
        { error: { code: 'FORBIDDEN_ORIGIN', message: 'Invalid Origin header' } },
        403
      );
    }
  } else {
    const referer = c.req.header('referer');
    if (referer) {
      try {
        const refererHost = new URL(referer).host;
        if (refererHost !== reqHost) {
          return c.json(
            { error: { code: 'FORBIDDEN_ORIGIN', message: 'Cross-origin referer rejected' } },
            403
          );
        }
      } catch {
        return c.json(
          { error: { code: 'FORBIDDEN_ORIGIN', message: 'Invalid Referer header' } },
          403
        );
      }
    }
  }

  return next();
}

/**
 * Resolves and validates the guest session cookie against D1.
 */
export async function requireSessionMiddleware(
  c: Context<{ Bindings: Env; Variables: AppVariables }>,
  next: Next
) {
  const rawToken = getCookie(c, SESSION_COOKIE_NAME);
  if (!rawToken || rawToken.length < 32) {
    return c.json(
      { error: { code: 'UNAUTHORIZED', message: 'Valid guest session required' } },
      401
    );
  }

  const tokenHash = await sha256Hex(rawToken);
  const repo = new SessionRepository(c.env.DB);
  const session = await repo.findValidByTokenHash(tokenHash);

  if (!session) {
    return c.json(
      { error: { code: 'UNAUTHORIZED', message: 'Session expired or invalid' } },
      401
    );
  }

  c.set('session', session);
  return next();
}
