// Collects garbage while nothing happens. Otherwise JavaScript does it when enough has piled up, which is often while
// someone waits for the result of a key press.
import { edenGC } from "bun:jsc";

/** Shorter than the time between two keys of someone who types fast, and longer than between two pictures. */
const PAUSE_MS = 40;
/** Each collection takes a few milliseconds of CPU, so not after every picture. JavaScript waits for about 8 in a long list. */
const PICTURES = 4;

export class Tidy {
  private timer: Timer | undefined;
  private pictures = 0;

  constructor(private readonly collect: () => void = edenGC) {}

  /** A picture was made, which leaves garbage. */
  soon(): void {
    clearTimeout(this.timer);
    if (++this.pictures < PICTURES) return;
    this.timer = setTimeout(() => {
      this.pictures = 0;
      this.collect();
    }, PAUSE_MS);
  }

  stop(): void {
    clearTimeout(this.timer);
  }
}
