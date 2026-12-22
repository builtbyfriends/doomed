// Prints what updates cost on this computer: bun packages/burger/test/measure.ts
import { stat } from "node:fs/promises";
import { Computer } from "./app";
import { TestProject } from "./project";

const app = (body: string, outside = "") => `
  import type { AppContext } from "burger";
  import { writeFileSync } from "node:fs";
  const report = (name: string, text: unknown) => writeFileSync(process.env.TEST_REPORTS + "/" + name, String(text));
  ${outside}
  export function start({ window, state }: AppContext) {
    const startedAt = performance.timeOrigin + performance.now();
    ${body}
  }
`;

const square = (color: number) => `window.draw([{ x: 220, y: 140, width: 200, height: 200, color: ${color} }]);`;
const onStop = `return () => report("stopped", performance.timeOrigin + performance.now());`;

const LOOP = `
  let time = performance.now(), sum = 0;
  for (let i = 0; i < 100_000_000; i++) sum = (sum * 31 + i) | 0;
  const loop = performance.now() - time;
  time = performance.now();
  for (let round = 0; round < 10; round++) {
    const items = Array.from({ length: 50_000 }, (_, i) => ({ id: (i * 7919) % 50_021, name: "n" + i }));
    items.sort((a, b) => a.id - b.id);
    sum += items[5]!.id;
  }
  state.sum = sum;
`;
const speed = (name: string) => `${LOOP} report("${name}", loop.toFixed(0) + " ms loop, " + (performance.now() - time).toFixed(0) + " ms objects");`;

const FEATURE = `
  class Cart {
    private items = new Map<string, { price: number; count: number }>();
    add(id: string, price: number, count = 1) {
      const item = this.items.get(id);
      if (item) item.count += count;
      else this.items.set(id, { price, count });
      return this;
    }
    total() { return [...this.items.values()].reduce((sum, { price, count }) => sum + price * count, 0); }
    print() { return [...this.items].sort(([a], [b]) => a.localeCompare(b)).map(([id, { price, count }]) => id.padEnd(12) + count + " x " + price.toFixed(2)).join("\\n"); }
  }
`;

async function memoryOf(pid: number): Promise<string> {
  if (process.platform === "darwin") {
    const text = await Bun.$`footprint ${pid}`.nothrow().quiet().text();
    return /Footprint: ([\d.]+ \w+)/i.exec(text)?.[1] ?? "unknown";
  }
  const text = await Bun.file(`/proc/${pid}/smaps_rollup`).text();
  return `${(Number(/^Pss:\s+(\d+)/m.exec(text)![1]) / 1024).toFixed(1)} MB (shared parts split)`;
}

const show = (what: string, value: unknown) => console.log(`${what.padEnd(46)} ${value}`);
const kb = (bytes: number) => `${(bytes / 1000).toFixed(1)} KB`;

{
  await using project = await TestProject.create(app(`${square(1)} ${speed("built")} ${onStop}`));
  show("executable", kb((await stat(project.built(process.platform === "win32" ? "Sample.exe" : "Sample"))).size));
  show("the app's compiled code", kb((await stat(project.built("app.program"))).size));
  await using computer = await Computer.create();
  // The first launch of a new executable can be slower, because macOS checks it.
  for (const launch of ["first", "second", "third"]) {
    const launched = performance.now();
    await using _app = await computer.launch(project);
    show(`${launch} launch until the window is open`, `${(performance.now() - launched).toFixed(0)} ms`);
  }
  await using running = await computer.launch(project);
  show("speed as built", await computer.waitForReport("built"));
  const children = async () => (await Bun.$`pgrep -P ${running.pid}`.nothrow().text()).trim().split("\n").map(Number);
  await Bun.sleep(500);
  show("memory, window process", await memoryOf(running.pid));
  show("memory, app code process", await memoryOf((await children())[0]!));

  const update = async (what: string, name: string, code: string) => {
    const before = project.network.downloaded;
    await project.publish(code);
    const startedAt = Number(await computer.waitForReport(name));
    const stoppedAt = Number(await computer.waitForReport("stopped"));
    show(`update: ${what}`, `${kb(project.network.downloaded - before)}, ${(startedAt - project.network.lastUpdateAt).toFixed(1)} ms after it was sent, ${(startedAt - stoppedAt).toFixed(1)} ms between old and new`);
  };
  const at = (name: string) => `report("${name}", startedAt);`;
  await update("another color", "a", app(`${square(2)} ${speed("built")} ${at("a")} ${onStop}`));
  await update("another color again", "b", app(`${square(3)} ${speed("built")} ${at("b")} ${onStop}`));
  await update("a new class", "c", app(`${square(3)} ${speed("updated")} ${at("c")} state.cart = new Cart().add("tea", 3).print(); ${onStop}`, FEATURE));
  show("speed after updates", await computer.waitForReport("updated"));
  await Bun.sleep(500);
  show("memory after updates, window process", await memoryOf(running.pid));
  show("memory after updates, app code process", await memoryOf((await children())[0]!));
}
{
  const step = (count: number) => app(`${square(count)} state.list = [${Array.from({ length: count }, (_, i) => `(${i} + Math.random()).toFixed(${i})`)}]; report("step", "${count} " + startedAt);`);
  await using project = await TestProject.create(step(1));
  for (let count = 2; count <= 11; count++) await project.publish(step(count));
  await using computer = await Computer.create();
  await using _running = await computer.launch(project);
  await Bun.sleep(1_500);
  const [count, startedAt] = (await computer.waitForReport("step")).split(" ");
  show("10 updates behind", `${kb(project.network.downloaded)}, now on step ${count}, ${(Number(startedAt) - project.network.lastConnectionAt).toFixed(0)} ms after connecting`);
}
process.exit();
