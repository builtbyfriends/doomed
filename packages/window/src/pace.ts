// Gives the display one new picture for each refresh while something moves. A second one in the same refresh would never
// show, and the next refresh could then have none, which looks choppy.

/** After a refresh, macOS can still be busy with the picture before. */
const AFTER_REFRESH_MS = 0.5;
/** Something moves if the picture before is at most this many refreshes old. */
const MOVING_REFRESHES = 3;
const RETRY_MS = 1;

export interface Refreshes {
  /** When one of them was, in ms. */
  at: number;
  every: number;
}

/** The refresh that a time is in, counted from any one of them, and when it and the next one start. */
export function refreshOf({ at, every }: Refreshes, time: number): { count: number; start: number; next: number } {
  const first = at + AFTER_REFRESH_MS;
  const count = Math.floor((time - first) / every);
  return { count, start: first + count * every, next: first + (count + 1) * every };
}

export class Pace {
  /** When the last picture was drawn. */
  private last = -Infinity;
  private waiting: Timer | undefined;

  constructor(
    /** Returns false if it can't yet. */
    private readonly show: () => boolean,
    private readonly refreshes: () => Refreshes,
    private readonly now: () => number,
  ) {}

  /** A timer is about to show a picture. */
  get busy(): boolean {
    return this.waiting !== undefined;
  }

  /** Shows the newest picture, now or right after the next refresh. */
  request(): void {
    if (this.waiting === undefined) this.showAfter(this.untilFree());
  }

  /** Shows the newest picture immediately for a display-link-paced frame, retrying if no picture is free yet. */
  showNow(refreshAt?: number): boolean {
    clearTimeout(this.waiting);
    this.waiting = undefined;
    const now = Math.max(this.now(), refreshAt ?? -Infinity);
    if (!this.show()) {
      this.later(RETRY_MS, () => 0);
      return false;
    }
    this.last = now;
    return true;
  }

  private showAfter(wait: number): void {
    if (wait <= 0) {
      const now = this.now();
      if (this.show()) this.last = now;
      // Even if that is late in the refresh, because waiting for the next one would leave this one without a picture.
      else this.later(RETRY_MS, () => 0);
    } else this.later(wait, () => this.untilFree());
  }

  /** Timers can be early, so this looks again how long it has to wait. */
  private later(ms: number, wait: () => number): void {
    this.waiting = setTimeout(() => {
      this.waiting = undefined;
      this.showAfter(wait());
    }, ms);
  }

  private untilFree(): number {
    const refreshes = this.refreshes();
    const now = this.now();
    // Nothing to be in step with, so this doesn't have to wait.
    if (now - this.last > MOVING_REFRESHES * refreshes.every) return 0;
    const { count, start, next } = refreshOf(refreshes, now);
    // In the second half, it could be ready just before the next refresh or just after it. Then the next one could show
    // two, or none.
    if (now - start < refreshes.every / 2 && count > refreshOf(refreshes, this.last).count) return 0;
    return next - now;
  }
}
