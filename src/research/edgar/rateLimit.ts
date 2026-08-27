/**
 * Token bucket honouring the SEC's published fair-access limit of 10 requests
 * per second. The clock and the sleep are injected so the limiter is testable
 * without real time passing.
 */
export interface TokenBucketOptions {
  readonly capacity: number;
  readonly refillPerSecond: number;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
}

export class TokenBucket {
  private tokens: number;
  private lastRefillMs: number;
  private readonly capacity: number;
  private readonly refillPerSecond: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private queue: Promise<void> = Promise.resolve();

  constructor(options: TokenBucketOptions) {
    if (options.capacity <= 0) throw new RangeError("TokenBucket: capacity must be > 0");
    if (options.refillPerSecond <= 0) throw new RangeError("TokenBucket: refillPerSecond must be > 0");
    this.capacity = options.capacity;
    this.refillPerSecond = options.refillPerSecond;
    this.now = options.now ?? (() => Date.now());
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.tokens = options.capacity;
    this.lastRefillMs = this.now();
  }

  private refill(): void {
    const t = this.now();
    const elapsed = Math.max(0, t - this.lastRefillMs);
    if (elapsed <= 0) return;
    this.tokens = Math.min(this.capacity, this.tokens + (elapsed / 1000) * this.refillPerSecond);
    this.lastRefillMs = t;
  }

  available(): number {
    this.refill();
    return this.tokens;
  }

  /** Serialised so concurrent callers cannot each observe the same free token. */
  acquire(): Promise<void> {
    const next = this.queue.then(() => this.acquireOne());
    // Keep the chain alive even if one waiter rejects.
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private async acquireOne(): Promise<void> {
    for (;;) {
      this.refill();
      if (this.tokens >= 1) {
        this.tokens -= 1;
        return;
      }
      const deficit = 1 - this.tokens;
      const waitMs = Math.max(1, Math.ceil((deficit / this.refillPerSecond) * 1000));
      await this.sleep(waitMs);
    }
  }
}

export const SEC_RATE_LIMIT = { capacity: 10, refillPerSecond: 10 } as const;
