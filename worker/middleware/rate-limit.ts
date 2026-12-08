import type { Context, Next } from 'hono';

interface Bucket {
  timestamps: number[];
}

/**
 * Lightweight sliding-window rate limiter per Worker isolate.
 * Combined with D1 daily budget accounting for global quota protection.
 */
export class SlidingWindowLimiter {
  private readonly buckets = new Map<string, Bucket>();

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number
  ) {}

  consume(key: string, now = Date.now()): { allowed: boolean; retryAfterSec: number } {
    const cutoff = now - this.windowMs;
    const bucket = this.buckets.get(key) ?? { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);

    if (bucket.timestamps.length >= this.maxRequests) {
      const oldest = bucket.timestamps[0];
      const retryAfterMs = Math.max(1000, oldest + this.windowMs - now);
      this.buckets.set(key, bucket);
      return {
        allowed: false,
        retryAfterSec: Math.ceil(retryAfterMs / 1000),
      };
    }

    bucket.timestamps.push(now);
    this.buckets.set(key, bucket);

    // Prevent unbounded memory growth across many keys
    if (this.buckets.size > 2000) {
      for (const [k, b] of this.buckets.entries()) {
        if (b.timestamps.every((ts) => ts <= cutoff)) {
          this.buckets.delete(k);
        }
      }
    }

    return { allowed: true, retryAfterSec: 0 };
  }
}

export function rateLimitMiddleware(
  limiter: SlidingWindowLimiter,
  keyFn: (c: Context) => string
) {
  return async (c: Context, next: Next) => {
    const key = keyFn(c);
    const result = limiter.consume(key);
    if (!result.allowed) {
      c.header('Retry-After', String(result.retryAfterSec));
      return c.json(
        {
          error: {
            code: 'RATE_LIMITED',
            message: 'Too many requests. Please wait before trying again.',
            retryAfterSec: result.retryAfterSec,
          },
        },
        429
      );
    }
    return next();
  };
}
