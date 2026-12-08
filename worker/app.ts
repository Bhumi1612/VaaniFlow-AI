import { Hono } from 'hono';
import type { AppVariables, Env, GeminiTokenService } from './types';
import { csrfSameOriginMiddleware } from './middleware/auth';
import { createSessionRoutes } from './routes/session';
import { createTokenRoutes } from './routes/token';
import { createTranscriptionRoutes } from './routes/transcriptions';
import { DefaultGeminiTokenService } from './services/gemini-token-service';

export interface CreateAppOptions {
  tokenService?: GeminiTokenService;
}

export function createApp(options: CreateAppOptions = {}): Hono<{
  Bindings: Env;
  Variables: AppVariables;
}> {
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  const tokenService = options.tokenService ?? new DefaultGeminiTokenService();

  app.onError((err, c) => {
    console.error('[api] Unhandled error:', err.message);
    return c.json(
      {
        error: {
          code: 'INTERNAL_ERROR',
          message: 'An unexpected server error occurred.',
        },
      },
      500
    );
  });

  // Protect all state-changing API requests against cross-origin CSRF
  app.use('/api/*', csrfSameOriginMiddleware);

  app.get('/api/health', async (c) => {
    try {
      await c.env.DB.prepare('SELECT 1 AS ok').first();
      return c.json({
        status: 'ok',
        database: 'connected',
        timestamp: new Date().toISOString(),
      });
    } catch {
      return c.json(
        {
          status: 'degraded',
          database: 'unavailable',
          timestamp: new Date().toISOString(),
        },
        503
      );
    }
  });

  app.route('/api/session', createSessionRoutes());
  app.route('/api/live-token', createTokenRoutes({ tokenService }));
  app.route('/api/transcriptions', createTranscriptionRoutes());

  app.all('/api/*', (c) => {
    return c.json(
      {
        error: {
          code: 'NOT_FOUND',
          message: 'API endpoint not found',
        },
      },
      404
    );
  });

  // Serve SPA / static assets when running in Cloudflare Workers
  app.get('*', async (c) => {
    if (c.env.ASSETS) {
      return c.env.ASSETS.fetch(c.req.raw);
    }
    return c.text('Not Found', 404);
  });

  return app;
}
