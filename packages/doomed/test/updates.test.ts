// These build a real app with the CLI, open it, push updates to it, and watch its window from outside.
import { expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { Computer, isRunning } from "./app";
import { TestProject } from "./project";
import { waitFor } from "./wait";

const ORANGE = 0xff5a36;
const GREEN = 0x2fbf71;
const BLUE = 0x3a7bff;

const TIMEOUT_MS = 60_000;
/** How long an update has to work before the app keeps it for the next launch, with some room. */
const TRIAL_MS = 6_000;

/** The code of an app that shows one square. `more` runs after that, inside `start`. */
const square = (color: number, more = "", outside = "") => `
  import type { AppContext } from "doomed";
  import { writeFileSync } from "node:fs";
  const report = (name: string, text: unknown) => writeFileSync(process.env.TEST_REPORTS + "/" + name, String(text));
  ${outside}
  export function start({ window, state }: AppContext) {
    window.draw([{ x: 220, y: 140, width: 200, height: 200, color: ${color} }]);
    ${more}
  }
`;

test("an update goes into the running app, with no close, click or restart", async () => {
  await using project = await TestProject.create(square(ORANGE));
  await using computer = await Computer.create();
  await using app = await computer.launch(project);
  await app.waitForColor(ORANGE);
  await app.withoutRestart(async () => {
    for (const color of [GREEN, BLUE, GREEN]) {
      await project.publish(square(color));
      await app.waitForColor(color);
    }
  });
}, TIMEOUT_MS);

test("an update carries only what changed", async () => {
  // Part of every version, and too random to compress. Sending the whole app would send this too.
  const unchanged = `(globalThis as any).unchanged = "${Buffer.from(crypto.getRandomValues(new Uint8Array(60_000))).toString("base64")}";`;
  await using project = await TestProject.create(square(ORANGE, unchanged));
  await using computer = await Computer.create();
  await using app = await computer.launch(project);
  await app.waitForColor(ORANGE);
  const before = project.network.downloaded;
  await project.publish(square(GREEN, unchanged));
  await app.waitForColor(GREEN);
  expect(project.network.downloaded - before).toBeLessThan(5_000);
}, TIMEOUT_MS);

test("updated code runs as machine code, as fast as the code the app was built with", async () => {
  // Runs once and briefly, so that an interpreter or a JIT has no time to warm up.
  const measure = (name: string) => `
    const started = performance.now();
    let sum = 0;
    for (let i = 0; i < 20_000_000; i++) sum = (sum * 31 + i) | 0;
    state.sum = sum;
    report("${name}", performance.now() - started);
  `;
  await using project = await TestProject.create(square(ORANGE, measure("built")));
  await using computer = await Computer.create();
  await using app = await computer.launch(project);
  const built = Number(await computer.waitForReport("built"));
  await project.publish(square(GREEN, measure("updated")));
  const updated = Number(await computer.waitForReport("updated"));
  expect(updated).toBeLessThan(built * 2);
}, TIMEOUT_MS);

test("an app that is several versions behind applies each update in order", async () => {
  await using project = await TestProject.create(square(ORANGE));
  // Each version adds to the one before, so its difference only fits on top of that one.
  const code = ["one", "two", "three"].map((name) => `state.${name} = [..."${name}"].map((letter) => letter.toUpperCase());`);
  await project.publish(square(BLUE, code.slice(0, 1).join("\n")));
  await project.publish(square(BLUE, code.slice(0, 2).join("\n")));
  await project.publish(square(GREEN, `${code.join("\n")}\nreport("state", JSON.stringify(state));`));

  await using computer = await Computer.create();
  await using app = await computer.launch(project);
  await app.waitForColor(GREEN);
  expect(JSON.parse(await computer.waitForReport("state"))).toEqual({
    one: ["O", "N", "E"],
    two: ["T", "W", "O"],
    three: ["T", "H", "R", "E", "E"],
  });
}, TIMEOUT_MS);

test("a connection that drops partway through several updates changes nothing until they all arrive", async () => {
  await using project = await TestProject.create(square(ORANGE));
  await project.publish(square(BLUE, `state.list = [3, 1, 2].sort((a, b) => a - b);`));
  await project.publish(square(GREEN, `state.list = [3, 1, 2].sort((a, b) => a - b).map((n) => n.toFixed(2));`));

  // Another computer shows how much there is to download.
  await using other = await Computer.create();
  await using otherApp = await other.launch(project);
  await otherApp.waitForColor(GREEN);
  await otherApp.close();
  const total = project.network.downloaded;

  await using computer = await Computer.create();
  project.network.cutAfter(Math.floor(total * 0.75));
  await using app = await computer.launch(project);
  await app.withoutRestart(async () => {
    await Bun.sleep(1_000);
    expect(project.network.isCut).toBe(true);
    await app.waitForColor(ORANGE);
    project.network.repair();
    await app.waitForColor(GREEN);
  });
}, TIMEOUT_MS);

test("an update that is damaged on the way is not run, and is downloaded again", async () => {
  await using project = await TestProject.create(square(ORANGE));
  await using computer = await Computer.create();
  await using app = await computer.launch(project);
  await app.waitForColor(ORANGE);
  await app.withoutRestart(async () => {
    project.network.corruptNextUpdate();
    await project.publish(square(GREEN));
    await app.waitForColor(GREEN);
    expect(project.network.hasCorrupted).toBe(true);
  });
}, TIMEOUT_MS);

test("an update that is signed with another key is not run", async () => {
  await using project = await TestProject.create(square(ORANGE));
  await using computer = await Computer.create();
  await using app = await computer.launch(project);
  await app.withoutRestart(async () => {
    const attacker = await project.createAttacker();
    await project.stopServer();
    await attacker.startServer();
    await attacker.publish(square(BLUE, `report("attacked", true);`));
    await Bun.sleep(2_000);
    await app.waitForColor(ORANGE);
    await attacker.stopServer();
    // Shows that the app was listening all along.
    await project.startServer();
    await project.publish(square(GREEN));
    await app.waitForColor(GREEN);
    await expect(computer.waitForReport("attacked")).rejects.toThrow("Timed out");
  });
}, TIMEOUT_MS);

test("state survives an update", async () => {
  await using project = await TestProject.create(
    square(ORANGE, `state.cart = new Map([["tea", { count: 2, added: new Date(0) }]]);`),
  );
  await using computer = await Computer.create();
  await using app = await computer.launch(project);
  await project.publish(
    square(GREEN, `const tea = (state.cart as Map<string, any>).get("tea"); report("tea", tea.count + " " + tea.added.toISOString());`),
  );
  expect(await computer.waitForReport("tea")).toBe("2 1970-01-01T00:00:00.000Z");
}, TIMEOUT_MS);

test("the version that was replaced has stopped", async () => {
  await using project = await TestProject.create(
    square(ORANGE, `setInterval(() => window.draw([{ x: 220, y: 140, width: 200, height: 200, color: ${ORANGE} }]), 5);`),
  );
  await using computer = await Computer.create();
  await using app = await computer.launch(project);
  await project.publish(square(GREEN));
  await app.waitForColor(GREEN);
  await Bun.sleep(300);
  await app.waitForColor(GREEN);
}, TIMEOUT_MS);

for (const [problem, code] of [
  ["throws", `throw new Error("This version is broken");`],
  ["throws a little later", `setTimeout(() => { throw new Error("This version is broken"); }, 300);`],
  ["crashes", `process.kill(process.pid, "SIGKILL");`],
  ["freezes", `while (true) {}`],
] as const) {
  test(`an update that ${problem} is undone in the same window, and the next one still applies`, async () => {
    await using project = await TestProject.create(square(ORANGE));
    await using computer = await Computer.create();
    await using app = await computer.launch(project);
    await app.waitForColor(ORANGE);
    await app.withoutRestart(async () => {
      await project.publish(square(BLUE, `report("broken", true); ${code}`));
      await computer.waitForReport("broken");
      await app.waitForColor(ORANGE);
      await project.publish(square(GREEN));
      await app.waitForColor(GREEN);
    });
  }, TIMEOUT_MS);
}

test("the app's code ends with the window's process, even while it is frozen", async () => {
  await using project = await TestProject.create(square(ORANGE, `report("pid", process.pid); while (true) {}`));
  await using computer = await Computer.create();
  let pid: number;
  {
    await using _app = await computer.launch(project);
    pid = Number(await computer.waitForReport("pid"));
    // Leaving this block kills the process with the window, without a chance to clean up.
  }
  try {
    await waitFor("the app's code to end", () => !isRunning(pid) || undefined);
  } finally {
    if (isRunning(pid)) process.kill(pid, "SIGKILL");
  }
}, TIMEOUT_MS);

test("the app opens with its last update when the server can't be reached", async () => {
  await using project = await TestProject.create(square(ORANGE));
  await using computer = await Computer.create();
  {
    await using app = await computer.launch(project);
    await project.publish(square(GREEN));
    await app.waitForColor(GREEN);
    await Bun.sleep(TRIAL_MS);
    await app.close();
  }
  await project.stopServer();
  await using app = await computer.launch(project);
  await app.waitForColor(GREEN);
}, TIMEOUT_MS);

test("the installed app leaves out the parts of Bun that it doesn't use", async () => {
  await using project = await TestProject.create(square(ORANGE));
  // An executable with all of Bun is over 140 MB.
  expect(Bun.file(project.executable).size).toBeLessThan(80_000_000);
}, TIMEOUT_MS);

test("an update can use parts of Bun that the installed app was built without", async () => {
  await using project = await TestProject.create(square(ORANGE));
  await using computer = await Computer.create();
  await using app = await computer.launch(project);
  await app.waitForColor(ORANGE);
  await app.withoutRestart(async () => {
    await project.publish(
      square(
        GREEN,
        `const database = new Database(":memory:");
         report("sum", (database.query("select 40 + 2 as sum").get() as { sum: number }).sum);
         void Bun.$\`echo from the shell\`.text().then((text) => report("shell", text.trim()));`,
        `import { Database } from "bun:sqlite";`,
      ),
    );
    await app.waitForColor(GREEN);
    expect(await computer.waitForReport("sum")).toBe("42");
    expect(await computer.waitForReport("shell")).toBe("from the shell");
  });
}, TIMEOUT_MS);

test("an update that adds code carries far less than the app", async () => {
  await using project = await TestProject.create(square(ORANGE));
  await using computer = await Computer.create();
  await using app = await computer.launch(project);
  await app.waitForColor(ORANGE);
  const before = project.network.downloaded;
  await project.publish(
    square(
      GREEN,
      `report("total", new Cart().add("tea", 3).add("cup", 9, 2).add("tea", 3).total());`,
      `class Cart {
         private items = new Map<string, { price: number; count: number }>();
         add(id: string, price: number, count = 1) {
           const item = this.items.get(id);
           if (item) item.count += count;
           else this.items.set(id, { price, count });
           return this;
         }
         total() { return [...this.items.values()].reduce((sum, { price, count }) => sum + price * count, 0); }
       }`,
    ),
  );
  await app.waitForColor(GREEN);
  expect(await computer.waitForReport("total")).toBe("24");
  // The app is about 20 times as large. The exact size moves by 100 KB when unrelated code moves.
  expect(project.network.downloaded - before).toBeLessThan(1_500_000);
}, TIMEOUT_MS);

test("the installed app can't be made to run other code", async () => {
  await using project = await TestProject.create(square(ORANGE));
  await using computer = await Computer.create();
  // This turns an executable that contains all of Bun into `bun` itself.
  const child = Bun.spawn([project.executable, "-e", `require("fs").writeFileSync(process.env.TEST_REPORTS + "/attacked", "true")`], {
    env: { ...process.env, ...computer.environment, BUN_BE_BUN: "1" },
    stdio: ["ignore", "ignore", "ignore"],
  });
  try {
    await expect(computer.waitForReport("attacked")).rejects.toThrow("Timed out");
  } finally {
    child.kill("SIGKILL");
    await child.exited;
  }
}, TIMEOUT_MS);

test("the installed app doesn't contain the source text of the app's code", async () => {
  await using project = await TestProject.create(
    // Calling toString is what makes the compiler keep the text. Any npm package may do it.
    square(ORANGE, `report("double", double.toString().length > 0 && double(21));`, `function double(n: number) { /* A comment for us only */ return n * 2; }`),
  );
  await using computer = await Computer.create();
  await using _app = await computer.launch(project);
  expect(await computer.waitForReport("double")).toBe("42");
  expect(Buffer.from(await Bun.file(project.executable).bytes()).includes("A comment for us only")).toBe(false);
}, TIMEOUT_MS);

test("the app's code only runs in the process that updates replace", async () => {
  await using project = await TestProject.create(square(ORANGE, "", `report("loaded-by-" + process.pid, true);`));
  await using computer = await Computer.create();
  await using app = await computer.launch(project);
  await app.waitForColor(ORANGE);
  const loaded = (await readdir(computer.home)).filter((name) => name.startsWith("loaded-by-"));
  expect(loaded).toHaveLength(1);
  expect(loaded).not.toContain(`loaded-by-${app.pid}`);
}, TIMEOUT_MS);
