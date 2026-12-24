// Updates of what stays the same while the app is open: the window, the drawing and the settings.
import { expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { Computer } from "./app";
import { TestProject } from "./project";

const ORANGE = 0xff5a36;
const GREEN = 0x2fbf71;
const BLUE = 0x3a7bff;

const TIMEOUT_MS = 60_000;
/** How long a version has to work before the app relies on it, with some room. */
const TRIAL_MS = 6_000;

const square = (color: number, more = "") => `
  import type { AppContext } from "doomed";
  export function start({ window }: AppContext) {
    window.draw([{ x: 220, y: 140, width: 200, height: 200, color: ${color} }]);
    ${more}
  }
`;

/** Changes only the window, which the app's code of any version can still talk to. */
const WINDOW_FILE = "window/viewport.ts";
const DRAW = "  draw(content: Shape[], page: Page | undefined, height: number): void {\n";

/** Makes the window draw this color instead of green, whatever the app's code says. */
const drawGreenAs = (color: number) => (code: string) =>
  code.replace(DRAW, `${DRAW}    content = content.map((shape) => ("color" in shape && shape.color === ${GREEN} ? { ...shape, color: ${color} } : shape));\n`);

/** Something that the window and the app's code have to agree on. */
const needNewWindow = (code: string) => `${code}\nexport const added = ${Math.random()};\n`;

test("an update replaces the app's code at once, and its window at the next launch", async () => {
  await using project = await TestProject.create(square(ORANGE), { ownFramework: true });
  await using computer = await Computer.create();
  {
    await using app = await computer.launch(project);
    await app.waitForColor(ORANGE);
    await project.changeFramework(WINDOW_FILE, drawGreenAs(BLUE));
    // Also only the window's side.
    await project.changeFramework("runtime.ts", (code) => `${code}\nexport const added = 1;\n`);
    await app.withoutRestart(async () => {
      await project.publish(square(GREEN));
      await app.waitForColor(GREEN);
      await Bun.sleep(TRIAL_MS);
    });
    await app.close();
  }
  await using app = await computer.launch(project);
  await app.waitForColor(BLUE);
  await app.withoutRestart(async () => {
    await project.publish(square(ORANGE));
    await app.waitForColor(ORANGE);
  });
}, TIMEOUT_MS);

test("an update that needs a newer window waits for the next launch", async () => {
  await using project = await TestProject.create(square(ORANGE), { ownFramework: true });
  await using computer = await Computer.create();
  {
    await using app = await computer.launch(project);
    await app.waitForColor(ORANGE);
    await project.changeFramework("messages.ts", needNewWindow);
    await project.publish(square(GREEN));
    await Bun.sleep(2_000);
    await app.waitForColor(ORANGE);
    await app.close();
  }
  await using app = await computer.launch(project);
  await app.waitForColor(GREEN);
}, TIMEOUT_MS);

test("a version that fails when it opens is undone in the same launch, and the next one still applies", async () => {
  await using project = await TestProject.create(square(ORANGE), { ownFramework: true });
  await using computer = await Computer.create();
  {
    await using app = await computer.launch(project);
    await app.waitForColor(ORANGE);
    await project.changeFramework("messages.ts", needNewWindow);
    await project.publish(square(GREEN, `setTimeout(() => { throw new Error("Broken"); }, 300);`));
    await Bun.sleep(2_000);
    await app.close();
  }
  {
    await using app = await computer.launch(project);
    await app.waitForColor(ORANGE);
    await project.publish(square(BLUE));
    await Bun.sleep(2_000);
    await app.close();
  }
  await using app = await computer.launch(project);
  await app.waitForColor(BLUE);
}, TIMEOUT_MS);

test("a version whose window crashes isn't opened again", async () => {
  await using project = await TestProject.create(square(ORANGE), { ownFramework: true });
  await using computer = await Computer.create();
  {
    await using app = await computer.launch(project);
    await app.waitForColor(ORANGE);
    await project.changeFramework(WINDOW_FILE, (code) => code.replace(DRAW, `${DRAW}    process.kill(process.pid, "SIGKILL");\n`));
    await project.publish(square(GREEN));
    await app.waitForColor(GREEN);
    await Bun.sleep(TRIAL_MS);
    await app.close();
  }
  const crashing = Bun.spawn([project.executable], { env: { ...process.env, ...computer.environment }, stdio: ["ignore", "ignore", "ignore"] });
  await crashing.exited;
  expect(crashing.signalCode).toBe("SIGKILL");
  // The app's code of that version works, so it continues in the window from before.
  await using app = await computer.launch(project);
  await app.waitForColor(GREEN);
}, TIMEOUT_MS);

test("installed apps still get updates after the executables in releases/ are lost", async () => {
  await using project = await TestProject.create(square(ORANGE));
  await using computer = await Computer.create();
  await using app = await computer.launch(project);
  await app.waitForColor(ORANGE);
  await rm(join(project.directory, "releases"), { recursive: true });
  await app.withoutRestart(async () => {
    await project.publish(square(GREEN));
    await app.waitForColor(GREEN);
    await project.publish(square(BLUE));
    await app.waitForColor(BLUE);
  });
}, TIMEOUT_MS);
