import type { GuestSession } from '../types';

export class SessionRepository {
  constructor(private readonly db: D1Database) {}

  async create(params: { id: string; tokenHash: string; expiresAt: string }): Promise<GuestSession> {
    await this.db
      .prepare(
        `INSERT INTO guest_sessions (id, token_hash, expires_at)
         VALUES (?, ?, ?)`
      )
      .bind(params.id, params.tokenHash, params.expiresAt)
      .run();

    const row = await this.db
      .prepare(`SELECT id, token_hash, created_at, expires_at FROM guest_sessions WHERE id = ?`)
      .bind(params.id)
      .first<GuestSession>();

    if (!row) {
      throw new Error('Failed to retrieve newly created guest session');
    }
    return row;
  }

  async findValidByTokenHash(tokenHash: string): Promise<GuestSession | null> {
    const row = await this.db
      .prepare(
        `SELECT id, token_hash, created_at, expires_at
         FROM guest_sessions
         WHERE token_hash = ?
           AND datetime(expires_at) > datetime('now')`
      )
      .bind(tokenHash)
      .first<GuestSession>();

    return row ?? null;
  }

  async pruneExpired(): Promise<void> {
    await this.db
      .prepare(`DELETE FROM guest_sessions WHERE datetime(expires_at) <= datetime('now')`)
      .run();
  }
}
