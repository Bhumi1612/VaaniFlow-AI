import { Hono } from 'hono';
import type { AppVariables, Env } from '../types';
import {
  createTranscriptionSchema,
  listTranscriptionsQuerySchema,
  updateTranscriptionSchema,
} from '../lib/validation';
import { TranscriptionRepository } from '../repositories/transcription-repository';
import { requireSessionMiddleware } from '../middleware/auth';

export function createTranscriptionRoutes(): Hono<{ Bindings: Env; Variables: AppVariables }> {
  const router = new Hono<{ Bindings: Env; Variables: AppVariables }>();

  router.use('*', requireSessionMiddleware);

  router.post('/', async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: { code: 'INVALID_JSON', message: 'Invalid JSON request body' } }, 400);
    }

    const parsed = createTranscriptionSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid transcription payload',
            details: parsed.error.flatten(),
          },
        },
        400
      );
    }

    const session = c.get('session');
    const repo = new TranscriptionRepository(c.env.DB);
    const created = await repo.create({
      id: crypto.randomUUID(),
      sessionId: session.id,
      title: parsed.data.title,
      originalText: parsed.data.original_text,
      editedText: parsed.data.edited_text,
      engine: parsed.data.engine,
      durationMs: parsed.data.duration_ms,
      status: parsed.data.status,
    });

    return c.json({ transcription: created }, 201);
  });

  router.get('/', async (c) => {
    const parsedQuery = listTranscriptionsQuerySchema.safeParse(c.req.query());
    if (!parsedQuery.success) {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid query parameters',
            details: parsedQuery.error.flatten(),
          },
        },
        400
      );
    }

    const session = c.get('session');
    const repo = new TranscriptionRepository(c.env.DB);
    const result = await repo.listBySession({
      sessionId: session.id,
      q: parsedQuery.data.q,
      engine: parsedQuery.data.engine,
      status: parsedQuery.data.status,
      limit: parsedQuery.data.limit,
      offset: parsedQuery.data.offset,
    });

    return c.json({
      transcriptions: result.items,
      total: result.total,
      limit: parsedQuery.data.limit,
      offset: parsedQuery.data.offset,
    });
  });

  router.get('/:id', async (c) => {
    const id = c.req.param('id');
    const session = c.get('session');
    const repo = new TranscriptionRepository(c.env.DB);
    const record = await repo.findByIdAndSession(id, session.id);

    if (!record) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Transcription not found' } },
        404
      );
    }

    return c.json({ transcription: record });
  });

  router.patch('/:id', async (c) => {
    const id = c.req.param('id');
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: { code: 'INVALID_JSON', message: 'Invalid JSON request body' } }, 400);
    }

    const parsed = updateTranscriptionSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid update payload',
            details: parsed.error.flatten(),
          },
        },
        400
      );
    }

    const session = c.get('session');
    const repo = new TranscriptionRepository(c.env.DB);
    const result = await repo.updateWithVersion({
      id,
      sessionId: session.id,
      expectedVersion: parsed.data.expected_version,
      title: parsed.data.title,
      originalText: parsed.data.original_text,
      editedText: parsed.data.edited_text,
      durationMs: parsed.data.duration_ms,
      status: parsed.data.status,
    });

    if (result.kind === 'not_found') {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Transcription not found' } },
        404
      );
    }

    if (result.kind === 'conflict') {
      return c.json(
        {
          error: {
            code: 'VERSION_CONFLICT',
            message: 'Transcription was modified by a newer request',
            currentVersion: result.currentVersion,
          },
        },
        409
      );
    }

    return c.json({ transcription: result.record });
  });

  router.delete('/:id', async (c) => {
    const id = c.req.param('id');
    const session = c.get('session');
    const repo = new TranscriptionRepository(c.env.DB);
    const deleted = await repo.deleteByIdAndSession(id, session.id);

    if (!deleted) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Transcription not found' } },
        404
      );
    }

    return c.json({ deleted: true, id });
  });

  return router;
}
