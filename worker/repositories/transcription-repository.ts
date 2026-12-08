import type { EngineType, TranscriptionRecord, TranscriptStatus } from '../types';

export interface CreateTranscriptionInput {
  id: string;
  sessionId: string;
  title?: string;
  originalText?: string;
  editedText?: string | null;
  engine: EngineType;
  durationMs?: number;
  status?: TranscriptStatus;
}

export interface UpdateTranscriptionInput {
  id: string;
  sessionId: string;
  expectedVersion: number;
  title?: string;
  originalText?: string;
  editedText?: string | null;
  durationMs?: number;
  status?: TranscriptStatus;
}

export type UpdateTranscriptionResult =
  | { kind: 'updated'; record: TranscriptionRecord }
  | { kind: 'conflict'; currentVersion: number }
  | { kind: 'not_found' };

export interface ListTranscriptionsFilter {
  sessionId: string;
  q?: string;
  engine?: EngineType;
  status?: TranscriptStatus;
  limit: number;
  offset: number;
}

export class TranscriptionRepository {
  constructor(private readonly db: D1Database) {}

  async create(input: CreateTranscriptionInput): Promise<TranscriptionRecord> {
    const title = input.title ?? 'Untitled session';
    const originalText = input.originalText ?? '';
    const editedText = input.editedText ?? null;
    const durationMs = input.durationMs ?? 0;
    const status = input.status ?? 'draft';

    await this.db
      .prepare(
        `INSERT INTO transcriptions (
          id, session_id, title, original_text, edited_text, engine, duration_ms, status, version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .bind(
        input.id,
        input.sessionId,
        title,
        originalText,
        editedText,
        input.engine,
        durationMs,
        status
      )
      .run();

    const created = await this.findByIdAndSession(input.id, input.sessionId);
    if (!created) {
      throw new Error('Failed to load created transcription');
    }
    return created;
  }

  async findByIdAndSession(id: string, sessionId: string): Promise<TranscriptionRecord | null> {
    const row = await this.db
      .prepare(
        `SELECT id, session_id, title, original_text, edited_text, engine, duration_ms, status, version, created_at, updated_at
         FROM transcriptions
         WHERE id = ? AND session_id = ?`
      )
      .bind(id, sessionId)
      .first<TranscriptionRecord>();

    return row ?? null;
  }

  async listBySession(filter: ListTranscriptionsFilter): Promise<{
    items: TranscriptionRecord[];
    total: number;
  }> {
    const conditions: string[] = ['session_id = ?'];
    const bindings: unknown[] = [filter.sessionId];

    if (filter.engine) {
      conditions.push('engine = ?');
      bindings.push(filter.engine);
    }

    if (filter.status) {
      conditions.push('status = ?');
      bindings.push(filter.status);
    }

    if (filter.q && filter.q.length > 0) {
      const pattern = `%${filter.q.toLowerCase()}%`;
      conditions.push(
        '(LOWER(title) LIKE ? OR LOWER(original_text) LIKE ? OR LOWER(COALESCE(edited_text, \'\')) LIKE ?)'
      );
      bindings.push(pattern, pattern, pattern);
    }

    const whereClause = conditions.join(' AND ');

    const countRow = await this.db
      .prepare(`SELECT COUNT(*) AS count FROM transcriptions WHERE ${whereClause}`)
      .bind(...bindings)
      .first<{ count: number }>();

    const rowsResult = await this.db
      .prepare(
        `SELECT id, session_id, title, original_text, edited_text, engine, duration_ms, status, version, created_at, updated_at
         FROM transcriptions
         WHERE ${whereClause}
         ORDER BY created_at DESC, rowid DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...bindings, filter.limit, filter.offset)
      .all<TranscriptionRecord>();

    return {
      items: rowsResult.results ?? [],
      total: Number(countRow?.count ?? 0),
    };
  }

  async updateWithVersion(input: UpdateTranscriptionInput): Promise<UpdateTranscriptionResult> {
    const assignments: string[] = ['version = version + 1', 'updated_at = CURRENT_TIMESTAMP'];
    const bindings: unknown[] = [];

    if (input.title !== undefined) {
      assignments.push('title = ?');
      bindings.push(input.title);
    }
    if (input.originalText !== undefined) {
      assignments.push('original_text = ?');
      bindings.push(input.originalText);
    }
    if (input.editedText !== undefined) {
      assignments.push('edited_text = ?');
      bindings.push(input.editedText);
    }
    if (input.durationMs !== undefined) {
      assignments.push('duration_ms = ?');
      bindings.push(input.durationMs);
    }
    if (input.status !== undefined) {
      assignments.push('status = ?');
      bindings.push(input.status);
    }

    const updateResult = await this.db
      .prepare(
        `UPDATE transcriptions
         SET ${assignments.join(', ')}
         WHERE id = ? AND session_id = ? AND version = ?`
      )
      .bind(...bindings, input.id, input.sessionId, input.expectedVersion)
      .run();

    const changes = updateResult.meta?.changes ?? 0;
    if (changes === 0) {
      const existing = await this.findByIdAndSession(input.id, input.sessionId);
      if (!existing) {
        return { kind: 'not_found' };
      }
      return { kind: 'conflict', currentVersion: existing.version };
    }

    const updated = await this.findByIdAndSession(input.id, input.sessionId);
    if (!updated) {
      return { kind: 'not_found' };
    }
    return { kind: 'updated', record: updated };
  }

  async deleteByIdAndSession(id: string, sessionId: string): Promise<boolean> {
    const result = await this.db
      .prepare(`DELETE FROM transcriptions WHERE id = ? AND session_id = ?`)
      .bind(id, sessionId)
      .run();

    return (result.meta?.changes ?? 0) > 0;
  }
}
