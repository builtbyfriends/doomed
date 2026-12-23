// Paces 120 Hz scroll ticks from a separate thread so postMessage wakes the window's kqueue like real input.
const duration = Number(Bun.argv[2] ?? 1200);
const start = performance.now();
const end = start + duration;
const step = 1000 / 119.2;
let next = start;
while (next < end) {
  const now = performance.now();
  if (next - now > 1.5) Bun.sleepSync(Math.floor(next - now - 1));
  while (performance.now() < next) {}
  postMessage(1);
  next += step;
}
postMessage(0);
