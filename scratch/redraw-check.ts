// Compares a window that was drawn in steps with one drawn at once, and prints which areas macOS drew.
process.env.DOOMED_HIDDEN = "1";
const { openWindow } = await import("../packages/doomed/src/window/macos");
const { desktop } = await import("../packages/doomed/test/desktop");
type Shape = import("../packages/doomed/src/window").Shape;
const [W, H] = [640, 480];
const step = (n: number): Shape[] => [
  { x: 24, y: 24, width: 592, height: 200, color: 0xffffff, border: 0xdcdcd7, radius: 10 },
  { x: 40, y: 40, width: 120, height: 18, text: `Count: ${n}`, size: 15, bold: false, color: 0x1d1d1b },
  { x: 40, y: 80, width: 220, height: 36, color: 0xffffff, border: 0x2f5fd0, borderWidth: 2, radius: 7 },
  { x: 53, y: 88, width: 100, height: 18, text: "jgÅ typed".slice(0, 3 + n), size: 15, bold: false, color: 0x1d1d1b, clip: { x: 52, y: 80, width: 196, height: 36 } },
  ...(n > 3 ? [{ x: 300, y: 300, width: 50, height: 50, color: 0xff5a36 }] : []),
  { x: 40, y: 400, width: 300, height: 18, text: "This never changes", size: 15, bold: true, color: 0x1d1d1b },
];
const last = Number(process.argv[2] ?? 6);
const window = await openWindow({ title: "redraw", width: W, height: H, background: 0xf7f7f5 }, () => {});
void window.run();
if (process.argv[3] === "steps") for (let n = 0; n <= last; n++) { console.error("step", n); window.draw(step(n)); await Bun.sleep(100); }
else window.draw(step(last));
await Bun.sleep(300);
const found = desktop.findWindow(process.pid)!;
const image = await desktop.capture(found, H);
const pixels = new Uint32Array(W * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) pixels[y * W + x] = image.colorAt(x, y);
console.log(Bun.hash(pixels).toString(16), "colors", new Set(pixels).size);
process.exit();
