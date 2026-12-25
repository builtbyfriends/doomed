// Turns scrolling into one step for each refresh of the display. Events come whenever the mouse or trackpad sends them,
// so without this some refreshes would get two and others none.

/** Without an event for this long, the next one is another movement of the hand. */
export const GESTURE_MS = 200;

/** Events can take this long to arrive. */
const ARRIVAL_MS = 2;
/** What an event says about when it happened is wrong if it's further away than this. */
const MAX_AGE_MS = 100;

export class Scrolling {
  /** How far everything was scrolled in total at a time. The oldest one that is still needed comes first. */
  private events: { at: number; total: number }[] = [];
  private given = 0;

  add(by: number, at: number, now: number, every: number): void {
    const happened = Math.abs(now - at) < MAX_AGE_MS ? at : now;
    let last = this.events.at(-1);
    // After a pause, this starts a new movement, which has to start soon.
    if (!last || happened - last.at > 3 * every) {
      last = { at: happened - 2 * every, total: last?.total ?? 0 };
      this.events.push(last);
    }
    this.events.push({ at: Math.max(happened, last.at), total: last.total + by });
  }

  get moving(): boolean {
    return this.events.length > 0;
  }

  /** How far to scroll now, for a refresh. It shows where the content was a little earlier, when all events are known. */
  step(refresh: number, every: number): number {
    const { events } = this;
    if (events.length === 0) return 0;
    const time = refresh - every - ARRIVAL_MS;
    while (events.length > 1 && events[1]!.at <= time) events.shift();
    const [from, to] = events as [{ at: number; total: number }, { at: number; total: number }?];
    if (!to) {
      // The next event can still belong to this movement.
      if (time - from.at > 3 * every) return this.rest();
      return this.give(from.total);
    }
    const passed = Math.max(0, (time - from.at) / (to.at - from.at));
    return this.give(from.total + (to.total - from.total) * passed);
  }

  /** Everything that is left, because something else happens now, such as a click. */
  rest(): number {
    const by = this.give(this.events.at(-1)?.total ?? this.given);
    this.events = [];
    this.given = 0;
    return by;
  }

  private give(total: number): number {
    const by = total - this.given;
    this.given = total;
    return by;
  }
}

/** How much of what the hand did before counts, for each event after it. */
const FADE = 0.9;
/** A swipe turns when it goes this many times as far the other way. */
const TURN = 2;

/** Which way a swipe goes. A hand wobbles, so a single event of a sideways swipe can go more up or down than sideways. */
export class Swipe {
  private across = 0;
  private along = 0;
  private last = -Infinity;
  private wasSideways: boolean | undefined;

  isSideways(by: number, byX: number, now: number): boolean {
    if (now - this.last > GESTURE_MS) {
      this.across = this.along = 0;
      this.wasSideways = undefined;
    }
    this.last = now;
    this.across = this.across * FADE + Math.abs(byX);
    this.along = this.along * FADE + Math.abs(by);
    const ratio = this.wasSideways === undefined ? 1 : this.wasSideways ? 1 / TURN : TURN;
    return (this.wasSideways = this.across > this.along * ratio);
  }
}

/** How much a pinch, or a wheel with Command or Control, zooms. More than 1 is closer. */
export const zoomOf = (by: number): number => Math.exp(-Math.max(-50, Math.min(50, by)) * 0.01);
