import { openWindow } from "./window";

const width = 640;
const height = 480;
const size = 200;

const window = openWindow({ title: "Square", width, height, background: 0x14141a });

window.drawSquare({
  x: (width - size) / 2,
  y: (height - size) / 2,
  size,
  color: 0xff5a36,
});

await window.run();
