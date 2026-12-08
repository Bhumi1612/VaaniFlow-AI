import { Hono } from 'hono';
import type { AppVariables, Env, GeminiTokenService } from '../types';
import { constantTimeEqual } from '../lib/crypto';
import { liveTokenRequestSchema } from '../lib/validation';
import { requireSessionMiddleware } from '../middleware/auth';
import { rateLimitMiddleware, SlidingWindowLimiter } from '../middleware/rate-limit';
import { UsageRepository } from '../repositories/usage-repository';

export function createTokenRoutes(options: {
  tokenService: GeminiTokenService;
}): Hono<{ Bindings: Env; Variables: AppVariables }> {
  const router = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  const sessionLimiter = new SlidingWindowLimiter(8, 60_000); // max 8 live tokens per minute per session

  router.use('*', requireSessionMiddleware);
  router.use(
    '*',
    rateLimitMiddleware(sessionLimiter, (c) => {
      const session = c.get('session') as { id: string } | undefined;
      return session?.id ?? c.req.header('cf-connecting-ip') ?? 'unknown';
    })
  );

  router.post('/', async (c) => {
    let rawBody: unknown = {};
    const contentLength = c.req.header('content-length');
    if (contentLength !== '0') {
      try {
        const text = await c.req.text();
        if (text.trim().length > 0) {
          rawBody = JSON.parse(text);
        }
      } catch {
        return c.json(
          { error: { code: 'INVALID_JSON', message: 'Invalid JSON request body' } },
          400
        );
      }
    }

    const parsed = liveTokenRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid token request payload',
          },
        },
        400
      );
    }

    const apiKey = c.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return c.json(
        {
          error: {
            code: 'CLOUD_UNAVAILABLE',
            message:
              'Gemini API key is not configured on the server. Switch to the local Whisper engine for offline transcription.',
          },
        },
        503
      );
    }

    const requiredDemoCode = c.env.DEMO_ACCESS_CODE?.trim();
    if (requiredDemoCode) {
      const provided = parsed.data.demoCode?.trim() ?? '';
      if (!provided || !constantTimeEqual(provided, requiredDemoCode)) {
        return c.json(
          {
            error: {
              code: 'DEMO_CODE_REQUIRED',
              message: 'Valid demo access code is required for the cloud engine.',
            },
          },
          403
        );
      }
    }

    const dailyBudgetRaw = Number.parseInt(c.env.DAILY_TOKEN_BUDGET ?? '200', 10);
    const dailyBudget = Number.isFinite(dailyBudgetRaw) && dailyBudgetRaw > 0 ? dailyBudgetRaw : 200;
    const today = new Date().toISOString().slice(0, 10);

    const usageRepo = new UsageRepository(c.env.DB);
    const budgetCheck = await usageRepo.consumeDailyTokenBudget(today, dailyBudget);
    if (!budgetCheck.allowed) {
      return c.json(
        {
          error: {
            code: 'DAILY_BUDGET_EXCEEDED',
            message:
              'Daily cloud demo quota has been reached. Please use the on-device Whisper engine.',
          },
        },
        429
      );
    }

    const model = c.env.GEMINI_LIVE_MODEL?.trim() || 'gemini-3.5-transcribe-live';

    try {
      const result = await options.tokenService.createEphemeralToken({
        apiKey,
        model,
      });

      return c.json({
        token: result.token,
        model: result.model,
        expiresAt: result.expiresAt,
        maxSessionDurationMs: 120_000,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown upstream error';
      // Log only safe diagnostic status, never API keys or tokens
      console.error('[live-token] Ephemeral token issuance failed:', message.slice(0, 160));
      return c.json(
        {
          error: {
            code: 'TOKEN_ISSUANCE_FAILED',
            message: 'Unable to issue temporary Gemini Live credentials right now.',
          },
        },
        502
      );
    }
  });

  return router;
}
