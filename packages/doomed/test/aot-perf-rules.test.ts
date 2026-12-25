// Tests for strict Bun 1.5 AOT compile-safety, trim-bloat, shape-mutation, and hot-loop performance lint rules.
import { describe, expect, test } from "bun:test";
import { checkSourceRules } from "@doomed/cli/agent/rules";

const rulesIn = (source: string, file = "src/app.tsx") => new Set(checkSourceRules(file, source).map((v) => v.rule));

describe("AOT, compile-safety, and hot-loop performance lint rules", () => {
  test("no-aot-dynamic catches Bun 1.5 AOT blockers: dynamic import/require, Function(), Proxy, built-in mutations, loader hooks, macros, debugger", () => {
    expect(rulesIn(`const m = import(dynamicPath);`).has("no-aot-dynamic")).toBe(true);
    expect(rulesIn(`const m = require(modName);`).has("no-aot-dynamic")).toBe(true);
    expect(rulesIn(`const fn = Function("return 1");`).has("no-aot-dynamic")).toBe(true);
    expect(rulesIn(`const p = new Proxy(target, handler);`).has("no-aot-dynamic")).toBe(true);
    expect(rulesIn(`const x = Reflect.construct(Foo, args);`).has("no-aot-dynamic")).toBe(true);
    expect(rulesIn(`const ok = value instanceof Function;`).has("no-aot-dynamic")).toBe(true);
    expect(rulesIn(`with (obj) { x = 1; }`).has("no-aot-dynamic")).toBe(true);
    expect(rulesIn(`debugger;`).has("no-aot-dynamic")).toBe(true);
    expect(rulesIn(`Bun.plugin({ name: "x", setup() {} });`).has("no-aot-dynamic")).toBe(true);
    expect(rulesIn(`module.register("./hook.ts");`).has("no-aot-dynamic")).toBe(true);
    expect(rulesIn(`import { x } from "./m" with { type: "macro" };`).has("no-aot-dynamic")).toBe(true);
    expect(rulesIn(`Array.prototype.first = function() { return this[0]; };`).has("no-aot-dynamic")).toBe(true);
    expect(rulesIn(`JSON.parse = customParse;`).has("no-aot-dynamic")).toBe(true);

    // Static string imports, read-only comparisons, and safe typeof/method calls stay clean
    expect(
      rulesIn(
        `import { x } from "./static"; const ok = typeof x === "function"; const arr = [1, 2].with(0, 9); const same = JSON.parse === other;`,
      ).has("no-aot-dynamic"),
    ).toBe(false);
  });

  test("no-aot-disk-read catches unembedded node:fs and Bun.file() reads in client app code", () => {
    expect(rulesIn(`import { readFileSync } from "node:fs";`).has("no-aot-disk-read")).toBe(true);
    expect(rulesIn(`const f = Bun.file("./data.json");`).has("no-aot-disk-read")).toBe(true);
    expect(rulesIn(`import { readFileSync } from "node:fs";`, "src/app.test.ts").has("no-aot-disk-read")).toBe(false);
  });

  test("no-aot-shape-mutation catches delete, Object.defineProperty, Object.setPrototypeOf, and __proto__", () => {
    expect(rulesIn(`const o = { a: 1 }; delete o.a;`).has("no-aot-shape-mutation")).toBe(true);
    expect(rulesIn(`Object.defineProperty(o, "x", { value: 1 });`).has("no-aot-shape-mutation")).toBe(true);
    expect(rulesIn(`Object.defineProperties(o, { x: { value: 1 } });`).has("no-aot-shape-mutation")).toBe(true);
    expect(rulesIn(`Object.setPrototypeOf(o, proto);`).has("no-aot-shape-mutation")).toBe(true);
    expect(rulesIn(`const p = o.__proto__;`).has("no-aot-shape-mutation")).toBe(true);

    // Safe Map.delete(), bracket `delete s.cart[id]` on Doomed record() fields, property keys named `delete`, and assigning `undefined` pass cleanly
    expect(
      rulesIn(
        `const m = new Map<string, number>(); m.delete("k"); delete s.cart[id]; const cfg = { delete: true }; const o: { a: number | undefined } = { a: 1 }; o.a = undefined;`,
      ).has("no-aot-shape-mutation"),
    ).toBe(false);
  });

  test("no-aot-trim-bloat catches Bun --trim blocking globals and server/VM/SQL modules in app code", () => {
    expect(rulesIn(`const mod = new WebAssembly.Module(buf);`).has("no-aot-trim-bloat")).toBe(true);
    expect(rulesIn(`const rw = new HTMLRewriter();`).has("no-aot-trim-bloat")).toBe(true);
    expect(rulesIn(`const now = Temporal.Now.instant();`).has("no-aot-trim-bloat")).toBe(true);
    expect(rulesIn(`import vm from "node:vm";`).has("no-aot-trim-bloat")).toBe(true);
    expect(rulesIn(`import { Database } from "bun:sqlite";`).has("no-aot-trim-bloat")).toBe(true);
    expect(rulesIn(`import { s3 } from "bun:s3";`).has("no-aot-trim-bloat")).toBe(true);

    // Test files and plain property keys/strings are exempt
    expect(rulesIn(`const x = { Temporal: "ok" }; const label = "WebAssembly";`).has("no-aot-trim-bloat")).toBe(false);
    expect(rulesIn(`import { Database } from "bun:sqlite";`, "src/app.test.ts").has("no-aot-trim-bloat")).toBe(false);
  });

  test("no-hot-loop-deopt catches .at(), object spread, try/catch, new RegExp(), and placeOf() inside loops", () => {
    expect(rulesIn(`for (let i = 0; i < arr.length; i++) { const last = arr.at(-1); }`).has("no-hot-loop-deopt")).toBe(
      true,
    );
    expect(rulesIn(`while (running) { items.push({ ...base, id: i }); }`).has("no-hot-loop-deopt")).toBe(true);
    expect(rulesIn(`for (let i = 0; i < n; i++) { try { work(i); } catch {} }`).has("no-hot-loop-deopt")).toBe(true);
    expect(rulesIn(`for (const s of list) { const re = new RegExp(s); }`).has("no-hot-loop-deopt")).toBe(true);
    expect(rulesIn(`for (const el of list) { const r = surface.placeOf(el); }`).has("no-hot-loop-deopt")).toBe(true);

    // Clean equivalents and non-loop / non-object-spread forms pass without false positives
    const clean = `
      const last = items.at(-1);
      const re = /^ok$/;
      const copy = { ...base, ready: true };
      for (let i = 0; i < items.length; i++) {
        const cur = items[items.length - 1];
        const { id, ...rest } = cur;
        const arr = [...other, id];
        const fixed = { id: cur.id, label: cur.label };
        const area = surface.placeOfPath(path);
      }
      const view = () => items.map((item) => <Card key={item.id} {...item} />);
    `;
    expect(rulesIn(clean).has("no-hot-loop-deopt")).toBe(false);
  });

  test("no-perf-anti-pattern catches JSON.parse(JSON.stringify(...)) deep clones", () => {
    expect(rulesIn(`const clone = JSON.parse(JSON.stringify(state));`).has("no-perf-anti-pattern")).toBe(true);
    expect(rulesIn(`const clone = structuredClone(state);`).has("no-perf-anti-pattern")).toBe(false);
  });
});
