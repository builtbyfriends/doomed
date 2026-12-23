// Sends drawings to the window no faster than it takes them. Otherwise they would pile up, and the window would show
// what the app looked like seconds ago.
import type { Page, Shape } from "./window";

/** The second is on its way while the window draws the first, so that the window doesn't have to wait for it. */
const MAX_SENT = 2;

export class Drawings {
  /** How many the window hasn't taken yet. */
  private sent = 0;
  /** The newest one that has to wait. */
  private next: [shapes: Shape[], page?: Page] | undefined;

  constructor(private readonly send: (shapes: Shape[], page?: Page) => void) {}

  draw(shapes: Shape[], page?: Page): void {
    if (this.sent < MAX_SENT) {
      this.sent++;
      return this.send(shapes, page);
    }
    // The one that this replaces can have moved the window to another position.
    const jump = page && this.next?.[1]?.jump;
    this.next = [shapes, jump ? { ...page, jump } : page];
  }

  /** The window took one. */
  taken(): void {
    this.sent--;
    const { next } = this;
    this.next = undefined;
    if (next) this.draw(...next);
  }
}
