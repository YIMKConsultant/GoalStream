/**
 * Tracks the RapidAPI plan's counters. Refreshes are never paced: the feed
 * refreshes as often as FEED_REFRESH_SECONDS / LIVE_REFRESH_SECONDS say.
 *
 * Every response carries the plan's counters:
 *   X-RateLimit-Requests-Limit      requests per window
 *   X-RateLimit-Requests-Remaining  what is left in this window
 *   X-RateLimit-Requests-Reset      seconds until the window resets
 *
 * Only a plan that is used up (0 left, or a 429) stops upstream calls until
 * the reset — calling then would only earn more 429s. The last scores are
 * shown meanwhile. Before the first response the counters are unknown.
 */
export interface HeaderSource { get(name: string): string | null }

export interface QuotaInfo {
  limit: number | null;
  remaining: number | null;
  resetAt: string | null;
}

export class QuotaBudget {
  private limit: number | null = null;
  private remaining: number | null = null;
  private resetAt = 0;

  constructor(private readonly now: () => number = Date.now) {}

  /** Read the plan counters from a response (any status, including 429). */
  observe(headers: HeaderSource, status: number) {
    const t = this.now();
    const num = (name: string) => {
      const v = headers.get(name);
      const n = v === null ? NaN : Number(v);
      return Number.isFinite(n) ? n : null;
    };
    const remaining = num('x-ratelimit-requests-remaining');
    const limit = num('x-ratelimit-requests-limit');
    const reset = num('x-ratelimit-requests-reset');
    if (remaining !== null) this.remaining = Math.max(0, remaining);
    if (limit !== null && limit > 0) this.limit = limit;
    if (reset !== null && reset > 0) this.resetAt = t + reset * 1000;
    if (status === 429) {
      this.remaining = 0;
      if (this.resetAt <= t) this.resetAt = t + 60 * 60 * 1000;   // no reset header: try again in an hour
    }
  }

  private rollOver(t: number) {
    if (this.remaining !== null && this.resetAt && t >= this.resetAt) {
      // A new window: the counters are unknown again until the next response.
      this.remaining = null;
    }
  }

  /** The plan is used up: nothing may go upstream until the reset. */
  exhausted(): boolean {
    this.rollOver(this.now());
    return this.remaining !== null && this.remaining <= 0;
  }

  /** Less than `share` (0–1) of the plan is left in this window; false while unknown. */
  low(share: number): boolean {
    this.rollOver(this.now());
    return this.remaining !== null && this.limit !== null && this.remaining < this.limit * share;
  }

  info(): QuotaInfo {
    this.rollOver(this.now());
    return {
      limit: this.limit,
      remaining: this.remaining,
      resetAt: this.remaining === null || !this.resetAt ? null : new Date(this.resetAt).toISOString(),
    };
  }
}
