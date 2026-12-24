// The part of the app's content that the window shows. Scrolling only moves this, so it doesn't wait for the app's code.
import type { A11yNode, InputEvent, Page, Shape } from ".";
import { movedClip } from "./clip";

export class Viewport {
  private content: Shape[] | undefined;
  private page: Page | undefined;
  private accessible: A11yNode[] = [];
  /** Where the person scrolled to. The rows for it can still be on their way. */
  private wanted = 0;
  /** The last position that the app knows. */
  private told = 0;
  /** How far down the window is in the content. */
  position = 0;
  /** How many pixels of the display one of ours has. */
  scale = 2;

  constructor(private readonly onEvent: (event: InputEvent) => void) {}

  get drawn(): boolean {
    return this.content !== undefined;
  }

  /** Takes new content. `height` is that of the window. */
  draw(content: Shape[], page: Page | undefined, height: number): void {
    // Otherwise a drawing from before the last scrolling would undo it.
    if (page && (!this.page || page.jump)) this.wanted = page.position;
    // After an update, the app can know an older position than the version before it.
    if (page) this.told = page.position;
    this.content = content;
    this.page = page;
    if (page?.a11y !== undefined) this.accessible = page.a11y;
    this.place(height);
  }

  /** The app only draws again if it hasn't sent all that shows now. */
  resize(height: number): void {
    this.place(height);
  }

  /** Whether the outer page itself overflows the window and can scroll vertically. */
  canScroll(height: number): boolean {
    return this.page !== undefined && this.page.height > height + 0.5;
  }

  /** Whether the app has to know about the wheel, because it's over a list or a strip in the page. */
  takesWheel({ by, byX = 0, isSideways = Math.abs(byX) > Math.abs(by), x = -1, y = -1 }: { by: number; byX?: number; isSideways?: boolean; x?: number; y?: number }): boolean {
    const down = y + this.position;
    return Boolean(this.page?.wheels?.some((area) => x >= area.x && x < area.x + area.width && down >= area.y && down < area.y + area.height && (!area.isStrip || isSideways)));
  }

  /** Returns whether the window has to show something else. */
  scrollBy(by: number, height: number): boolean {
    if (!this.page) {
      this.onEvent({ type: "scroll", by });
      return false;
    }
    const before = this.position;
    this.wanted += by;
    this.place(height);
    return this.position !== before;
  }

  /** Gives the app an event that is about what the window shows now. */
  tell(event: InputEvent): void {
    if (this.page) {
      this.wanted = this.position;
      if (this.told !== this.position) this.tellPosition();
    }
    this.onEvent(event);
  }

  /** What the window shows, from its own top left. */
  shapes(height: number): Shape[] {
    const { content = [], page, position } = this;
    if (!page) return content;
    const shown: Shape[] = [];
    for (const shape of content) {
      const y = shape.y - position;
      if (y >= height || y + ("text" in shape ? shape.size * 2 : shape.height) <= 0) continue;
      shown.push(shape.clip ? { ...shape, y, clip: movedClip(shape.clip, 0, -position) } : { ...shape, y });
    }
    return shown;
  }

  /** Accessible elements currently inside the window, translated to window coordinates. */
  a11y(height: number): A11yNode[] {
    const { accessible, page, position } = this;
    if (!page) return accessible;
    const shown: A11yNode[] = [];
    for (const node of accessible) {
      const y = node.y - position;
      if (y >= height || y + node.height <= 0) continue;
      shown.push({ ...node, y });
    }
    return shown;
  }

  private place(height: number): void {
    if (!this.page) return;
    const { from, to } = this.page;
    this.wanted = Math.max(0, Math.min(this.wanted, this.page.height - height));
    // Where there are no rows yet, it waits at the last one instead of showing nothing.
    const reached = Math.max(from, Math.min(this.wanted, to - height));
    // Whole pixels of the display, so that text stays sharp and the picture can move instead of being drawn again.
    this.position = Math.round(reached * this.scale) / this.scale;
    // Early enough for the rows to arrive before they are needed.
    const near = (from > 0 && this.wanted - from < height / 2) || (to < this.page.height && to - this.wanted - height < height / 2);
    if (near && Math.abs(this.wanted - this.told) >= height / 4) this.tellPosition();
  }

  private tellPosition(): void {
    this.told = this.wanted;
    this.onEvent({ type: "scrolled", to: this.wanted });
  }
}
