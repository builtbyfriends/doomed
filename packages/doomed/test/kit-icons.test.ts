import { expect, test } from "bun:test";
import { Glob } from "bun";
import { ICON_DATA } from "../src/ui/kit/icons";

test("components only use icons that every app has", async () => {
  const missing: string[] = [];
  for await (const file of new Glob("*.ts").scan(`${import.meta.dir}/../src/ui/kit`)) {
    const code = await Bun.file(`${import.meta.dir}/../src/ui/kit/${file}`).text();
    for (const [use] of code.matchAll(/Icon, \{[^}]*?name: [^,}]+/g)) {
      for (const [, name] of use.slice(use.indexOf("name:")).matchAll(/"([^"]+)"/g)) if (!ICON_DATA[name!]) missing.push(`${file}: ${name}`);
    }
  }
  expect(missing).toEqual([]);
});
