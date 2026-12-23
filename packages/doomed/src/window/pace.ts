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

  /** Shows the newest picture, now or right after the next refresh. */
  request(): void {
    if (this.waiting === undefined) this.showOrWait();
  }

  private showOrWait(): void {
    const now = this.now();
    let wait = this.untilFree(now);
    if (wait <= 0) {
      if (this.show()) {
        this.last = now;
        return;
      }
      wait = RETRY_MS;
    }
    this.waiting = setTimeout(() => {
      this.waiting = undefined;
      // Timers can be early.
      this.showOrWait();
    }, wait);
  }

  private untilFree(now: number): number {
    const { at, every } = this.refreshes();
    // Nothing to be in step with, so this doesn't have to wait.
    if (now - this.last > MOVING_REFRESHES * every) return 0;
    const start = at + AFTER_REFRESH_MS;
    const refreshOf = (time: number) => Math.floor((time - start) / every);
    const passed = (now - start) / every - refreshOf(now);
    // In the second half, it could be ready just before the next refresh or just after it. Then the next one could show
    // two, or none.
    if (passed < 0.5 && refreshOf(now) > refreshOf(this.last)) return 0;
    return start + (refreshOf(now) + 1) * every - now;
  }
}
