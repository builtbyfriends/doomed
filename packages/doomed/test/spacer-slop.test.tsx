/** @jsxImportSource doomed */
// Agents like to hold things apart with empty elements and copied numbers. The rules point them to `gap`, `padding` and tokens.
import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { app, auditFrame, Canvas, feature, Stack, Text, type Node } from "../src";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { Surface } from "@doomed/ui/surface";
import { checkSourceRules, formatRuleViolations, inspectRules } from "@doomed/cli/agent/rules";

const folders: string[] = [];
afterAll(() => folders.forEach((folder) => rmSync(folder, { recursive: true, force: true })));

function appOf(files: Record<string, string>): string {
  const folder = mkdtempSync(join(tmpdir(), "doomed-slop-"));
  folders.push(folder);
  for (const [name, source] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), source);
  }
  return folder;
}
const rulesIn = (view: string) => checkSourceRules("view.tsx", `export const View = () => (\n  <Stack gap="md">\n    ${view}\n    <Text>End</Text>\n  </Stack>\n);`).map(({ rule }) => rule);

test.each([
  `<Canvas plain label="" width={8} height={1} shapes={[]} />`,
  `<Canvas plain label="Space" width={8} height={1} shapes={[]} />`,
  `<Canvas label="" width={8} height={1} shapes={[]}></Canvas>`,
  `<Stack height="fill" />`,
  `<Stack minHeight={12}></Stack>`,
  `<Text> </Text>`,
  `<Text size="xs">{" "}</Text>`,
  `<Text>{""}</Text>`,
])("%s is a spacer", (view) => {
  expect(rulesIn(view)).toEqual(["no-spacer"]);
});

test.each([
  `<Canvas label="Whiteboard" width={200} height={100} shapes={[]} />`,
  `<Canvas plain label="Room" width={200} height={100} shapes={[]} onStart={a.start} />`,
  `<Canvas plain label="Dot" width={8} height={8} shapes={[{ circle: true, x: 4, y: 4, radius: 4 }]} />`,
  `<Canvas plain label="Month" width={8} height={8} shapes={s.now ? month(s.now) : []} />`,
  `<Stack height="fill" end={<Save />} />`,
  `<Stack height="fill" backdrop={stars} />`,
  `<Stack {...rest} />`,
  `<Stack onSize={a.resize} height="fill" />`,
  `<Text>{s.name}</Text>`,
  `<Text>{s.name || " "}</Text>`,
  `<Text>·</Text>`,
  `<Text>12</Text>`,
  `<Text>&nbsp;</Text>`,
  `<Text>a<Text bar="danger">{""}</Text>b</Text>`,
  `<Text>It's here</Text><Text>Don't</Text>`,
  `{/* <Stack /> */}`,
])("%s isn't a spacer", (view) => {
  expect(rulesIn(view)).toEqual([]);
});

test("a spacer after an apostrophe in a text is still found", () => {
  expect(rulesIn(`<Text>Don't</Text>\n    <Stack height="fill" />`)).toEqual(["no-spacer"]);
});

test("a component that is only a spacer is reported once, with all places that use it", () => {
  const folder = appOf({
    "components/bits.tsx": `import { Canvas } from "doomed";\n/** Room of an exact size. */\nexport const Room = ({ width = 1, height = 1 }: { width?: number; height?: number }) => (\n  <Canvas plain label="" width={width} height={height} shapes={[]} />\n);\n`,
    "rest.tsx": `import { Stack } from "doomed";\nexport function Rest() {\n  return <Stack height="fill" />;\n}\n`,
    "list.tsx": `import { Room } from "./components/bits";\nexport const List = () => (\n  <Stack>\n    <Room height={8} />\n    <Text>One</Text>\n    <Room height={8} />\n  </Stack>\n);\n`,
    "list.test.tsx": `const x = <Room height={8} />;\n`,
  });
  const violations = inspectRules(folder);
  expect(violations).toMatchObject([
    { rule: "no-spacer", file: join("components", "bits.tsx"), line: 4, uses: ["list.tsx:4", "list.tsx:6"] },
    { rule: "no-spacer", file: "rest.tsx", line: 3, uses: [] },
  ]);
  const [said] = formatRuleViolations(violations);
  expect(said).toContain("`Room` is only empty space, and 2 places use it: list.tsx:4, list.tsx:6");
  expect(said).toContain("As `gap` or `padding`, 8 px is \"sm\".");
  expect(said).toContain("doomed guide ui");
});

test("a component that has more than the spacer isn't blamed for it", () => {
  const folder = appOf({ "row.tsx": `export const Row = () => (\n  <Stack>\n    <Stack height="fill" />\n    <Text>a</Text>\n  </Stack>\n);\nexport const Page = () => <Row />;\n` });
  expect(inspectRules(folder)).toMatchObject([{ rule: "no-spacer", line: 3 }]);
  expect(inspectRules(folder)[0]!.uses).toBeUndefined();
});

test("pixels that are the same as a token have to be the token", () => {
  const corrections = (view: string, space?: Record<string, number>) => checkSourceRules("view.tsx", view, { design: space && { space } }).map(({ rule, correction }) => [rule, correction]);
  expect(corrections(`<Stack gap={8}><A /></Stack>`)).toEqual([["use-space-token", `Write gap="sm" instead of gap={8}`]]);
  expect(corrections(`<Stack gap={0}><A /></Stack>`)).toEqual([["use-space-token", `Write gap="none" instead of gap={0}`]]);
  expect(corrections(`<Surface padding={{ x: 16, y: 6 }}><A /></Surface>`)).toEqual([["use-space-token", `Write padding={{ x: "md", y: 6 }} instead of padding={{ x: 16, y: 6 }}`]]);
  expect(corrections(`<Stack padding={{ x: 6, bottom: 16, top: 0 }}><A /></Stack>`)).toEqual([["use-space-token", `Write padding={{ x: 6, bottom: "md", top: "none" }} instead of padding={{ x: 6, bottom: 16, top: 0 }}`]]);
  // The app's own values count, not the defaults.
  expect(corrections(`<Stack gap={16}><A /></Stack>`, { md: 14 })).toEqual([]);
  expect(corrections(`<Stack gap={14}><A /></Stack>`, { md: 14 })).toEqual([["use-space-token", `Write gap="md" instead of gap={14}`]]);
  // Pixels between the tokens are fine, and so is what is calculated.
  expect(corrections(`<Surface padding={{ x: 6, y: "sm" }}><Stack gap={6}><A /></Stack><Stack gap={wide ? 8 : 6}><A /></Stack></Surface>`)).toEqual([]);
});

test("the same raw color three times has to be a token", () => {
  const files = {
    "a.tsx": `const a = [{ color: 0x58A6FF }, { color: 0x58a6ff }];\n`,
    "b.ts": `const b = { color: 0x58a6ff, border: 0x141414 };\nconst c = [0x141414, 0x141414, 0xffffff, 0xffffff, 0xffffff];\n`,
    "colors.ts": `export const sky = defineColor("sky", { light: 0x222222, dark: 0x222222 });\nconst x = { light: 0x222222, dark: 0x222222 };\n`,
    "b.test.ts": `const seen = 0x141414;\n`,
  };
  const found = inspectRules(appOf(files), { theme: "dark", color: { control: { light: 0x000000, dark: 0x141414 } } });
  expect(found).toMatchObject([
    { rule: "repeated-color", file: "a.tsx", line: 1, uses: ["a.tsx:1", "a.tsx:1", "b.ts:1"] },
    { rule: "repeated-color", file: "b.ts", line: 1, uses: ["b.ts:1", "b.ts:2", "b.ts:2"] },
  ]);
  expect(found[0]!.correction).toContain("0x58a6ff is written 3 times");
  expect(found[0]!.correction).toContain("defineColor");
  expect(found[1]!.correction).toContain(`"control"`);
});

test("the examples keep these rules", async () => {
  const examples = join(import.meta.dir, "../../../examples");
  for (const name of readdirSync(examples)) {
    const config = join(examples, name, "doomed.config.ts");
    if (existsSync(config)) expect(formatRuleViolations(inspectRules(join(examples, name, "src"), (await import(config)).default.design))).toEqual([]);
  }
});

test("the audit finds spacers on the screen, wherever they come from", () => {
  const Space = ({ height }: { height: number }) => <Canvas plain label="" width={1} height={height} shapes={[]} />;
  const findings = (content: () => Node) => {
    const Demo = feature("demo", { state: {}, actions: {}, view: () => <Stack>{content()}</Stack> });
    const engine = new Engine(app({ title: "Demo", features: [Demo], view: () => <Demo /> }));
    const surface = new Surface({ metrics: estimatedMetrics, width: 400, height: 300, render: () => engine.render(() => {}, () => {}), draw() {}, copy() {} });
    return auditFrame(surface).filter(({ rule }) => rule === "empty-spacer");
  };
  expect(findings(() => [<Space key="a" height={8} />, <Text key="b">One</Text>, <Space key="c" height={8} />, <Space key="d" height={20} />])).toMatchObject([
    { severity: "warning", detail: expect.stringContaining("3 empty drawings only take up space (1×8 twice, 1×20)") },
  ]);
  expect(findings(() => [<Space key="a" height={8} />, <Text key="b">One</Text>])).toEqual([]);
  expect(findings(() => [1, 2, 3].map((n) => <Canvas key={n} label={`Board ${n}`} width={50} height={50} shapes={[]} />))).toEqual([]);
});
