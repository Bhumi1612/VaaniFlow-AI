import { z } from 'zod';

export const engineSchema = z.enum(['gemini', 'whisper', 'self-hosted']);
export const statusSchema = z.enum(['draft', 'completed', 'interrupted']);

export const createTranscriptionSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  original_text: z.string().max(100_000).optional(),
  edited_text: z.string().max(100_000).nullable().optional(),
  engine: engineSchema.default('gemini'),
  duration_ms: z.number().int().min(0).max(3_600_000).optional(),
  status: statusSchema.optional(),
});

export const updateTranscriptionSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    original_text: z.string().max(100_000).optional(),
    edited_text: z.string().max(100_000).nullable().optional(),
    duration_ms: z.number().int().min(0).max(3_600_000).optional(),
    status: statusSchema.optional(),
    expected_version: z.number().int().min(1),
  })
  .refine(
    (val) =>
      val.title !== undefined ||
      val.original_text !== undefined ||
      val.edited_text !== undefined ||
      val.duration_ms !== undefined ||
      val.status !== undefined,
    { message: 'At least one field must be provided for update' }
  );

export const listTranscriptionsQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  engine: engineSchema.optional(),
  status: statusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});

export const liveTokenRequestSchema = z.object({
  demoCode: z.string().trim().max(128).optional(),
});
