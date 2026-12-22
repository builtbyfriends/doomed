// Gives the display one new picture for each refresh. A second one in the same refresh would never show, and the next
// refresh could then have none, which looks choppy.

/** Pictures have to be ready this long before a refresh to show in it. */
const READY_MS = 1.5;

const RETRY_MS = 1;

export interface Refreshes {
  /** When one of them was, in ms. */
  at: number;
  every: number;
}

export class Pace {
  private last = -Infinity;
  private waiting: Timer | undefined;

  constructor(
    /** Returns false if it can't yet. */
    private readonly show: () => boolean,
    private readonly refreshes: () => Refreshes,
    private readonly now: () => number,
  ) {}

  /** Shows the newest picture now, or right after the refresh that already has one. */
  request(): void {
    if (this.waiting !== undefined) return;
    const wait = this.untilFree();
    if (wait <= 0) this.go();
    else this.later(wait);
  }

  private later(ms: number): void {
    this.waiting = setTimeout(() => {
      this.waiting = undefined;
      // Timers can be early.
      const wait = this.untilFree();
      if (wait > 0) this.later(wait);
      else this.go();
    }, ms);
  }

  private go(): void {
    if (!this.show()) return this.later(RETRY_MS);
    // After it, because drawing can take until the next refresh.
    this.last = this.now();
  }

  private untilFree(): number {
    const { at, every } = this.refreshes();
    const refreshOf = (time: number) => Math.floor((time + READY_MS - at) / every);
    const now = this.now();
    if (refreshOf(now) > refreshOf(this.last)) return 0;
    return at + (refreshOf(this.last) + 1) * every - READY_MS - now;
  }
}
