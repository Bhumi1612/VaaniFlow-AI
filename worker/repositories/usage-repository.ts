export class UsageRepository {
  constructor(private readonly db: D1Database) {}

  async consumeDailyTokenBudget(usageDate: string, dailyLimit: number): Promise<{
    allowed: boolean;
    count: number;
  }> {
    // Ensure row exists
    await this.db
      .prepare(
        `INSERT OR IGNORE INTO daily_token_usage (usage_date, token_count)
         VALUES (?, 0)`
      )
      .bind(usageDate)
      .run();

    // Atomic conditional increment so concurrent requests cannot overshoot budget
    const updateRes = await this.db
      .prepare(
        `UPDATE daily_token_usage
         SET token_count = token_count + 1, updated_at = CURRENT_TIMESTAMP
         WHERE usage_date = ? AND token_count < ?`
      )
      .bind(usageDate, dailyLimit)
      .run();

    const row = await this.db
      .prepare(`SELECT token_count FROM daily_token_usage WHERE usage_date = ?`)
      .bind(usageDate)
      .first<{ token_count: number }>();

    const count = Number(row?.token_count ?? 0);
    return {
      allowed: (updateRes.meta?.changes ?? 0) > 0,
      count,
    };
  }
}
