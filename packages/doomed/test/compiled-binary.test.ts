// Headless compiled-binary invariants (no OS window opened): executable trim size and BUN_BE_BUN hardening.
import { expect, test } from "bun:test";
import { Computer } from "./app";
import { TestProject } from "./project";

const ORANGE = 0xff5a36;
const TIMEOUT_MS = 60_000;

const square = (color: number, more = "", outside = "") => `
  import type { AppContext } from "doomed";
  import { writeFileSync } from "node:fs";
  const report = (name: string, text: unknown) => writeFileSync(process.env.TEST_REPORTS + "/" + name, String(text));
  ${outside}
  export function start({ window }: AppContext) {
    window.draw([{ x: 220, y: 140, width: 200, height: 200, color: ${color} }]);
    ${more}
  }
`;

test("the installed app leaves out the parts of Bun that it doesn't use", async () => {
  await using project = await TestProject.create(square(ORANGE));
  // An executable with all of Bun is over 140 MB.
  expect(Bun.file(project.executable).size).toBeLessThan(80_000_000);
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
