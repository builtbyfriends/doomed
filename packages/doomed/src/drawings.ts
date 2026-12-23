// Sends drawings to the window no faster than it takes them. Otherwise they would pile up, and the window would show
// what the app looked like seconds ago.
import type { Page, Shape } from "./window";

export class Drawings {
  /** The window hasn't taken the last one yet. */
  private sent = false;
  /** The newest one since then. */
  private next: [shapes: Shape[], page?: Page] | undefined;

  constructor(private readonly send: (shapes: Shape[], page?: Page) => void) {}

  draw(shapes: Shape[], page?: Page): void {
    if (!this.sent) {
      this.sent = true;
      return this.send(shapes, page);
    }
    // The one that this replaces can have moved the window to another position.
    const jump = page && this.next?.[1]?.jump;
    this.next = [shapes, jump ? { ...page, jump } : page];
  }

  /** The window took the last one. */
  taken(): void {
    this.sent = false;
    const { next } = this;
    this.next = undefined;
    if (next) this.draw(...next);
  }
}
