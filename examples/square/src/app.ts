import type { AppContext } from "doomed";

const size = 200;

export function start({ window }: AppContext): void {
  window.draw([{ x: (640 - size) / 2, y: (480 - size) / 2, width: size, height: size, color: 0xff5a36 }]);
}
