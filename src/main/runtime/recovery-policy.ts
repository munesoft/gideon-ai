export type RestartDecision =
  | { exhausted: false; attempt: number; retryInMs: number }
  | { exhausted: true; attempt: number; retryInMs: 0 };

export class RestartPolicy {
  private attempt = 0;
  private windowStartedAt = 0;

  constructor(
    private readonly maxAttempts = 5,
    private readonly windowMs = 60_000,
    private readonly delays = [250, 1_000, 3_000, 7_500, 15_000],
  ) {}

  next(now = Date.now()): RestartDecision {
    if (!this.windowStartedAt || now - this.windowStartedAt > this.windowMs) {
      this.windowStartedAt = now;
      this.attempt = 0;
    }
    this.attempt += 1;
    if (this.attempt > this.maxAttempts) return { exhausted: true, attempt: this.attempt, retryInMs: 0 };
    return {
      exhausted: false,
      attempt: this.attempt,
      retryInMs: this.delays[Math.min(this.attempt - 1, this.delays.length - 1)] ?? 15_000,
    };
  }

  markHealthy(): void {
    this.attempt = 0;
    this.windowStartedAt = 0;
  }
}
