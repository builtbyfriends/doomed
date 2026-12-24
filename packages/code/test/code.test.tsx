import { describe, expect, test } from "bun:test";
import { app, choice, feature, list, optional, record, number, Stack, Text, text } from "doomed";
import { AppTest } from "doomed/test";
import typescript from "@shikijs/langs-precompiled/typescript";
import { Diff, editsOf, FileTree, highlighter } from "../src";
import { blend, type Blended, editOf, markedRuns } from "../src/blend";
import { changesOf, type Fold, inOneColumn, type Pair } from "../src/rows";

const numbered = (count: number) => Array.from({ length: count }, (_, at) => `line ${at + 1}\n`).join("");
const pairs = (rows: (Pair | Fold)[]) => rows.map((row) => (row.type === "fold" ? `fold ${row.count}` : `${row.before?.number ?? "-"} ${row.after?.number ?? "-"}`));

const PATCH = `diff --git a/one.ts b/one.ts
--- a/one.ts
+++ b/one.ts
@@ -10,3 +10,4 @@
 const a = 1;
-const b = 2;
+const b = 3;
+const c = 4;
 const d = 5;
diff --git a/two.ts b/two.ts
--- a/two.ts
+++ b/two.ts
@@ -1 +1 @@
-old
+new
`;

describe("the rows of a diff", () => {
  test("lines around a change show, and the others fold", () => {
    const before = numbered(20);
    const { rows, added, removed } = changesOf("a.txt", { before, after: before.replace("line 10\n", "ten\nand a half\n") }, 2);
    expect(pairs(rows)).toEqual(["fold 7", "8 8", "9 9", "10 10", "- 11", "11 12", "12 13", "fold 8"]);
    expect({ added, removed }).toEqual({ added: 2, removed: 1 });
    expect(pairs((rows.at(-1) as Fold).lines!)[0]).toBe("13 14");
    expect(pairs((rows.at(-1) as Fold).lines!).at(-1)).toBe("20 21");
  });

  test("lines between two changes keep the right numbers", () => {
    const before = numbered(30);
    const { rows } = changesOf("a.txt", { before, after: before.replace("line 5\n", "").replace("line 25\n", "x\n") }, 1);
    expect(pairs(rows)).toEqual(["fold 3", "4 4", "5 -", "6 5", "fold 17", "24 23", "25 24", "26 25", "fold 4"]);
    expect(pairs((rows[4] as Fold).lines!)[0]).toBe("7 6");
  });

  test("new, deleted and equal files, and a missing line end", () => {
    expect(pairs(changesOf("a", { before: "", after: "x\ny\n" }).rows)).toEqual(["- 1", "- 2"]);
    expect(pairs(changesOf("a", { before: "x\n", after: "" }).rows)).toEqual(["1 -"]);
    expect(changesOf("a", { before: "x\n", after: "x\n" }).rows).toEqual([]);
    expect(changesOf("a", { before: "x", after: "x\r\ny" }).after).toEqual(["x", "y"]);
  });

  test("every line of both files is in the rows once, for any change and context", () => {
    const lines = numbered(12).split(/(?<=\n)/);
    const changed = [lines.slice(2), lines.slice(0, 9), ["new\n", ...lines], [...lines, "new\n"], lines.toSpliced(5, 0, "new\n"), lines.toSpliced(3, 2).toSpliced(7, 1, "a\n", "b\n"), []];
    for (const after of changed) {
      for (const context of [0, 1, 3]) {
        const { rows } = changesOf("a", { before: lines.join(""), after: after.join("") }, context);
        const all = rows.flatMap((row) => (row.type === "fold" ? row.lines! : [row]));
        for (const [side, length] of [["before", lines.length], ["after", after.length]] as const) {
          const found = all.flatMap((pair) => pair[side] ?? []);
          expect(found).toEqual(Array.from({ length }, (_, index) => ({ index, number: index + 1 })));
        }
      }
    }
  });

  test("a patch gives the lines that it has, with the file's numbers", () => {
    const { rows, after } = changesOf("one.ts", { patch: PATCH });
    expect(pairs(rows)).toEqual(["fold 9", "10 10", "11 11", "- 12", "12 13"]);
    expect((rows[0] as Fold).lines).toBeUndefined();
    expect(after[2]).toBe("const c = 4;");
    expect(() => changesOf("three.ts", { patch: PATCH })).toThrow("The patch has no changes to three.ts. It has: one.ts, two.ts");
  });

  test("in one column, old lines come before new ones", () => {
    const { rows } = changesOf("a", { before: "a\nb\nz\n", after: "c\nd\nz\n" });
    expect(pairs(inOneColumn(rows as Pair[]))).toEqual(["1 -", "2 -", "- 1", "- 2", "3 3"]);
  });
});

/** `3~4` is an edited line, `3-` a removed one and `+4` an added one. */
const blendedRows = (rows: Blended[]) =>
  rows.map((row) => {
    if (row.type === "fold") return `fold ${row.count}`;
    if (row.type === "edit") return `${row.before.number}~${row.after.number}`;
    if (row.type === "removed") return row.lines.map(({ number }) => `${number}-`).join(" ");
    return row.type === "added" ? `+${row.after.number}` : `${row.before!.number} ${row.after!.number}`;
  });
const blendOf = (before: string, after: string) => blendedRows(blend(changesOf("a.ts", { before, after })));

describe("a blended diff", () => {
  test("an edited line is one row, and removed lines come before added ones", () => {
    expect(blendOf("const rate = 0.1;\nold();\nlast\n", "const rate = 0.2;\nlast\n")).toEqual(["1~1", "2-", "3 2"]);
    expect(blendOf("import a\nfoo(1, 2)\n", "class B {}\n")).toEqual(["1- 2-", "+1"]);
  });

  test("an edited line is found when new lines are before it, between two, or after it", () => {
    const [one, two] = ["const before = itemsTotal(items);", "const tax = before * rate;"];
    const [oneNow, twoNow] = ["let before = itemsTotal(items);", "const tax = round(before * rate);"];
    expect(blendOf(`${one}\n${two}\n`, `// New\n${oneNow}\nif (x) y();\n${twoNow}\nz();\n`)).toEqual(["+1", "1~2", "+3", "2~4", "+5"]);
  });

  test("every line of both files is in the rows once", () => {
    const before = "a(1)\nb(2, 3)\nc\nd(4)\ne\n";
    for (const after of ["b(2, 5)\na(1)\nd(4, 4)\n", "", "x\ny\nz\nb(2)\n", `new\n${before}`, "e\nd(4)\nc\n"]) {
      const { rows, ...lines } = changesOf("a", { before, after }, 99);
      const all = blend({ rows, ...lines }) as Exclude<Blended, Fold>[];
      const old = all.flatMap((row) => (row.type === "removed" ? row.lines : row.type === "added" ? [] : (row.before ?? [])));
      const now = all.flatMap((row) => (row.type === "removed" ? [] : (row.after ?? [])));
      expect(old.map(({ index }) => index)).toEqual(lines.before.map((_, index) => index));
      expect(now.map(({ index }) => index)).toEqual(lines.after.map((_, index) => index));
    }
  });

  test("a very large change still gives each line, without comparing all of them", () => {
    const rows = blendOf(numbered(400), numbered(400).replaceAll("line", "row"));
    expect(rows.slice(0, 2)).toEqual([Array.from({ length: 400 }, (_, at) => `${at + 1}-`).join(" "), "+1"]);
    expect(rows).toHaveLength(401);
  });

  test("new words are marked, and gone words have a place in the new line", () => {
    expect(editOf('import { a } from "x";', 'import { a, b } from "x";')).toMatchObject({ added: [[10, 13]], gone: [] });
    expect(editOf('import { a, b } from "x";', 'import { b } from "x";')).toMatchObject({ added: [], gone: [9] });
    expect(editOf("const rate = 0.1;", "const rate = 0.2;")).toMatchObject({ added: [[15, 16]], gone: [15] });
    expect(editOf("return sum; // Old", "return sum;")).toMatchObject({ added: [], gone: [11] });
    expect(editOf("const x = arr[i];", "const x = list[j];")).toMatchObject({ added: [[10, 14], [15, 16]], gone: [10, 15] });
    expect(editOf("const res = obj.foo(a, b);", "const res = map.bar(x, b);")).toMatchObject({ added: [[12, 15], [16, 19], [20, 21]], gone: [12, 16, 20] });
    expect(editOf("total(items);", "total(items, two words);")).toMatchObject({ added: [[11, 22]], gone: [] });
    expect(editOf("total(items, one, two);", "total(items);")).toMatchObject({ gone: [11], removed: [[11, 21]] });
    expect(editOf("  return sum;", "    return sum;")).toEqual({ added: [], gone: [], removed: [], alike: 1 });
    expect(editOf("return sum;", "throw error(reason);")).toBeUndefined();
  });

  test("an app can find the edited lines by itself", () => {
    const edits = editsOf(["// Old", "const rate = 0.1;", "return sum; // Old one"], ["const rate = 0.2;", "import x;", "return sum;"]);
    expect(edits).toEqual([
      { before: 1, after: 0, added: [[15, 16]], gone: [15], removed: [[15, 16]] },
      { before: 2, after: 2, added: [], gone: [11], removed: [[12, 22]] },
    ]);
  });

  test("marks cut the colored parts, and no text gets lost", () => {
    const runs = [{ text: "const", color: "keyword" as const }, { text: " rate = 2;" }];
    expect(markedRuns(runs, { added: [[3, 8]], gone: [8, 15] })).toEqual([
      { text: "con", color: "keyword" },
      { text: "st", color: "keyword", isNew: true },
      { text: " ra", isNew: true },
      { text: "te = 2;", isAfterGone: true },
      { text: " ", isAfterGone: true },
    ]);
  });
});

describe("the colors of code", () => {
  const code = highlighter([typescript]);

  test("each kind of word has the name of its color", () => {
    const [line, comment] = code.lines("a.ts", 'export const rate: Rate = round("0.2", 3);\n// Why');
    const colorOf = (word: string) => line!.find(({ text }) => text.trim() === word)?.color;
    expect(["const", "Rate", "round", '"0.2"', "3"].map(colorOf)).toEqual(["keyword", "type", "function", "string", "number"]);
    expect(comment).toEqual([{ text: "// Why", color: "comment" }]);
  });

  test("an app can have its own names", () => {
    const own = highlighter([typescript], { scopes: { word: ["keyword"], out: ["keyword.control.export"] }, plain: ["keyword.operator"] });
    expect(own.lines("a.ts", "export let a = await b;")[0]).toEqual([{ text: "export", color: "out" }, { text: " let a = " }, { text: "await", color: "word" }, { text: " b;" }]);
  });

  test("no text gets lost", () => {
    const source = "const a = `x ${b} y`;\n\n\tif (a) {\n  }\n";
    expect(code.lines("a.ts", source).map((line) => line.map(({ text }) => text).join("")).join("\n")).toBe(source);
  });

  test("a language that the app doesn't name, and very long code, stay plain", () => {
    expect(code.lines("a.rs", "fn main() {}\n")).toEqual([[{ text: "fn main() {}" }], []]);
    expect(code.lines("a.ts", `const a = 1;${" ".repeat(100_000)}`)[0]).toHaveLength(1);
  });

  test("languages from the other package say what to import", () => {
    const wrong = highlighter([{ name: "x", scopeName: "source.x", patterns: [{ match: "a" }], repository: {} } as any]);
    expect(() => wrong.lines("a.x", "a")).toThrow('Import the languages from "@shikijs/langs-precompiled"');
  });
});

const BEFORE = numbered(20);
const AFTER = BEFORE.replace("line 10\n", "ten\n");
const at = { side: choice(["after", "before"]), line: number() };
const Review = feature("review", {
  state: { layout: choice(["unified", "split", "blended"]), notes: list(record(at)), pressed: optional(record(at)) },
  actions: {
    lay: { input: { layout: choice(["unified", "split", "blended"]) }, run: (s, { layout }) => { s.layout = layout; } },
    note: { input: at, run: (s, note) => { s.notes.push(note); } },
    press: { input: at, run: (s, where) => { s.pressed = where; } },
  },
  view: (s, a) => (
    <Stack>
      <Text>{s.pressed ? `Pressed ${s.pressed.side} ${s.pressed.line}` : "Not pressed"}</Text>
      <Diff path="a.txt" before={BEFORE} after={AFTER} layout={s.layout} notes={s.notes.map((note) => ({ ...note, content: <Text>{`Note on ${note.side} ${note.line}`}</Text> }))} onLine={(where) => a.press(where)} />
    </Stack>
  ),
});

describe("Diff", () => {
  const open = () => new AppTest(app({ title: "Review", features: [Review], view: () => <Review /> }));

  test("shows the changes and how many", () => {
    const t = open();
    for (const shown of ["a.txt", "+1 -1", "Show 6 unchanged lines", "line 10", "ten"]) t.sees(shown);
    t.seesNo("line 5\n");
  });

  test("a fold opens", () => {
    const t = open();
    t.press("Show 6 unchanged lines");
    t.sees("line 1\n");
    t.sees("Show 7 unchanged lines");
    t.seesNo("Show 6 unchanged lines");
  });

  test("a line number says which side it's on", () => {
    const t = open();
    t.press("Old line 10");
    t.sees("Pressed before 10");
    t.press("Line 10");
    t.sees("Pressed after 10");
  });

  test("a note shows under its line, also when the line was in a fold", () => {
    const t = open();
    t.do("review.note", { side: "before", line: 10 });
    t.do("review.note", { side: "after", line: 18 });
    const screen = t.screen();
    expect(screen.indexOf("line 10")).toBeLessThan(screen.indexOf("Note on before 10"));
    expect(screen.indexOf("Note on before 10")).toBeLessThan(screen.indexOf("ten"));
    expect(screen.indexOf("line 18")).toBeLessThan(screen.indexOf("Note on after 18"));
    expect(screen.indexOf("Note on after 18")).toBeLessThan(screen.indexOf("line 19"));
  });

  test("split shows lines that didn't change on both sides", () => {
    const t = open();
    t.do("review.lay", { layout: "split" });
    expect(t.screen().match(/line 9\n/g)).toHaveLength(2);
    t.sees("Old line 9");
  });

  const EDITED = numbered(6).replace("line 2\n", "").replace("line 5\n", "line five, 5\n");
  const openBlended = (nameRemoved?: (lines: readonly string[]) => string) =>
    new AppTest(app({ title: "Blended", features: [], view: () => <Diff layout="blended" path="a.txt" before={numbered(6)} after={EDITED} nameRemoved={nameRemoved} /> }));

  test("blended shows the file as it is now, and says what was removed", () => {
    const t = openBlended((lines) => `“${lines.join()}”`);
    t.sees("~1 +0 -1");
    t.sees("Removed “line 2” (1 line)");
    t.sees("line five, 5");
    expect(t.screen()).not.toMatch(/^\s*line 5$/m);
  });

  test("in blended, a press on an edited line or on removed lines shows the old code, and Escape hides it", () => {
    const t = openBlended();
    t.press("What line 4 was");
    expect(t.screen()).toMatch(/line 5$/m);
    t.key("Escape");
    expect(t.screen()).not.toMatch(/line 5$/m);
    t.press("Removed 1 line, from old line 2");
    expect(t.screen()).toMatch(/line 2$/m);
  });

  test("a lot of removed code scrolls in its popover, which fits in the window", () => {
    const before = numbered(200);
    const t = new AppTest(app({ title: "Long", features: [], view: () => <Diff layout="blended" path="a.txt" before={before} after="line 1\n" /> }));
    t.press("Removed 199 lines, from old line 2");
    t.sees("line 200");
    expect(t.audit().filter(({ severity }) => severity === "error")).toEqual([]);
  });

  test("in blended, a note on a removed line shows under its place", () => {
    const t = open();
    t.do("review.lay", { layout: "blended" });
    t.do("review.note", { side: "before", line: 10 });
    t.press("Line 10");
    t.sees("Pressed after 10");
    const screen = t.screen();
    expect(screen.indexOf("Removed 1 line")).toBeLessThan(screen.indexOf("Note on before 10"));
    expect(screen.indexOf("Note on before 10")).toBeLessThan(screen.indexOf("ten"));
  });

  test("everything is readable, in light and dark", () => {
    const t = open();
    for (const layout of ["unified", "split", "blended"]) {
      t.do("review.lay", { layout });
      for (const isDark of [false, true]) expect(t.audit({ isDark }).filter(({ rule }) => rule === "low-contrast")).toEqual([]);
    }
  });

  test("two contents that are the same have no changes", () => {
    const t = new AppTest(app({ title: "Same", features: [], view: () => <Diff path="a.txt" before="x" after="x" /> }));
    t.sees("No changes");
  });
});

const FILES = ["README.md", { path: "src/app.ts", status: "modified" as const }, "src/ui/button.ts", "src/ui/input.ts", "lib/deep/er/one.ts"];
const Files = feature("files", {
  state: { path: text() },
  actions: { show: { input: { path: text() }, run: (s, { path }) => { s.path = path; } } },
  view: (s, a) => (
    <Stack>
      <Text>{`Shows ${s.path || "nothing"}`}</Text>
      <FileTree id="tree" label="Files" search files={FILES} selected={s.path} onSelect={(path) => a.show({ path })} />
    </Stack>
  ),
});

describe("FileTree", () => {
  const open = () => new AppTest(app({ title: "Files", features: [Files], view: () => <Files /> }));
  const paths = (t: AppTest) => [...t.screen().matchAll(/\[([^\]]+)\]/g)].map(([, path]) => path);

  test("folders come first, and a folder with only a folder in it is one row", () => {
    expect(paths(open())).toEqual(["lib/deep/er/", "lib/deep/er/one.ts", "src/", "src/ui/", "src/ui/button.ts", "src/ui/input.ts", "src/app.ts", "README.md"]);
  });

  test("a folder closes and opens, and a file is chosen", () => {
    const t = open();
    t.press("src/");
    expect(paths(t)).toEqual(["lib/deep/er/", "lib/deep/er/one.ts", "src/", "README.md"]);
    t.press("src/");
    t.press("src/ui/input.ts");
    t.sees("Shows src/ui/input.ts");
  });

  test("search shows the matches in their folders, and the tree comes back", () => {
    const t = open();
    t.press("src/");
    t.type("Search files", "button");
    expect(paths(t)).toEqual(["src/", "src/ui/", "src/ui/button.ts"]);
    t.type("Search files", "zzz");
    t.sees('No files match "zzz"');
    t.type("Search files", "");
    expect(paths(t)).toEqual(["lib/deep/er/", "lib/deep/er/one.ts", "src/", "README.md"]);
  });

  test("two apps with the same files don't change each other", () => {
    const [one, two] = [open(), open()];
    one.press("src/");
    expect(paths(two)).toHaveLength(8);
    expect(paths(one)).toHaveLength(4);
  });

  test("the keys move, open and close", () => {
    const t = open();
    t.click("lib/deep/er/one.ts");
    t.sees("Shows lib/deep/er/one.ts");
    t.key("ArrowDown");
    t.key("ArrowLeft");
    expect(paths(t)).toEqual(["lib/deep/er/", "lib/deep/er/one.ts", "src/", "README.md"]);
    t.key("ArrowRight");
    t.key("ArrowRight");
    t.key("ArrowDown");
    t.key("Enter");
    t.sees("Shows src/ui/button.ts");
  });
});

// Bun can't install a package that names a workspace, not even in its `devDependencies`.
test("apps outside of this repo can install it", async () => {
  for (const name of ["code", "doomed"]) expect(await Bun.file(new URL(`../../${name}/package.json`, import.meta.url)).text()).not.toContain("workspace:");
});
