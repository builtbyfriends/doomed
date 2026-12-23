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
    // Preserve a queued jump or accessibility tree update if the replacing frame omits them.
    const prev = this.next?.[1];
    const jump = Boolean(page && prev?.jump);
    const a11y = page ? (page.a11y ?? prev?.a11y) : undefined;
    const nextPage =
      page && (jump || a11y !== page.a11y)
        ? { ...page, ...(jump && { jump: true }), ...(a11y !== undefined && { a11y }) }
        : page;
    this.next = [shapes, nextPage];
  }

  /** The window took one. */
  taken(): void {
    this.sent--;
    const { next } = this;
    this.next = undefined;
    if (next) this.draw(...next);
  }
}
