// The part of the app that updates replace while it runs. It can import types
// and its own modules, but reaches the window only through what it is given.
import type { AppContext } from "./live";

const size = 200;

export function start({ window }: AppContext): void {
  window.drawSquare({ x: (640 - size) / 2, y: (480 - size) / 2, size, color: 0xff5a36 });
}
