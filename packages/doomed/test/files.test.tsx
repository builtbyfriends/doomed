/** @jsxImportSource doomed */
// Files that people choose in the file dialog or drop on the app.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { app, feature, FileInput, flag, list, Modal, number, Press, record, Stack, Surface, Text, text, type Node } from "../src";
import { AppTest } from "@doomed/ui/test";
import { mountWebApp } from "@doomed/web";
import { describeFiles, dialogTypes } from "@doomed/window/macos/files";

const PDF = { name: "passport.pdf", size: 2_000, type: "application/pdf" };
const PNG = { name: "photo.png", size: 3_000, type: "image/png" };

function show(view: (state: any, actions: any) => Node) {
  const Files = feature("files", {
    state: { files: list(record({ name: text(), size: number() })), over: flag(false), who: text() },
    actions: {
      take: { input: { who: text(), files: list(record({ name: text(), size: number() })) }, run: (s, { who, files }) => Object.assign(s, { who, files }) },
      hold: { input: { over: flag() }, run: (s, { over }) => void (s.over = over) },
    },
    view: (s, a) => view(s, a),
  });
  const t = new AppTest(app({ title: "Files", features: [Files], view: () => <Files /> }));
  return { t, state: () => (t.engine.state as any).files };
}
const named = (files: readonly { name: string; size: number }[]) => files.map(({ name, size }) => ({ name, size }));

test("a press opens the file dialog, and gets what someone chooses", () => {
  const { t, state } = show((_, a) => <Press id="add" label="Add photos" chooseFiles={{ accept: ["image/*"], multiple: true }} onPress={() => {}} onFiles={(files) => a.take({ who: "press", files: named(files) })} />);
  t.click("Add photos");
  expect(t.fileChoice).toEqual({ accept: ["image/*"], multiple: true });
  t.chooseFiles();
  expect(state().files).toEqual([]);
  t.click("Add photos");
  t.chooseFiles([PNG]);
  expect(state()).toMatchObject({ who: "press", files: [{ name: "photo.png", size: 3_000 }] });
  expect(() => t.chooseFiles([PNG])).toThrow("No file dialog is open");
});

test("the innermost element that takes files gets them, and knows when they're over it", () => {
  const { t, state } = show((s, a) => (
    <Surface label="Page" onFiles={(files) => a.take({ who: "page", files: named(files) })}>
      <Stack>
        <Surface label="Rest"><Text>Drop anywhere</Text></Surface>
        <Surface label="Cover" onFiles={(files) => a.take({ who: "cover", files: named(files) })} onFilesOver={(over) => a.hold({ over })}>
          <Text>{s.over ? "Let go" : "A cover"}</Text>
        </Surface>
      </Stack>
    </Surface>
  ));
  t.dropFiles("Cover", [PNG], () => t.sees("Let go"));
  t.sees("A cover");
  expect(state().who).toBe("cover");
  t.dropFiles("Rest", [PNG]);
  expect(state().who).toBe("page");
});

test("nothing behind a modal takes dropped files", () => {
  const { t, state } = show((_, a) => (
    <Stack>
      <Surface label="Behind" height="fill" onFiles={(files) => a.take({ who: "behind", files: named(files) })}><Text>Behind</Text></Surface>
      <Modal title="Ask" open><Text>Sure?</Text></Modal>
    </Stack>
  ));
  t.dropFiles("Behind", [PNG]);
  expect(state().who).toBe("");
});

test("FileInput takes files from its button and dropped ones, and says why it doesn't take others", () => {
  const { t, state } = show((s, a) => <FileInput id="scan" label="Scan" accept={["image/*", ".pdf"]} maxBytes={2_500} multiple={false} files={s.files} onFilesChange={(files) => a.take({ who: "input", files: named(files) })} />);
  t.click("Browse: Scan");
  expect(t.fileChoice).toEqual({ accept: ["image/*", ".pdf"], multiple: false });
  t.chooseFiles([PDF]);
  expect(state().files).toEqual([{ name: "passport.pdf", size: 2_000 }]);
  t.sees("passport.pdf (2 kB)");
  t.dropFiles("scan", [PNG, { name: "run.exe", size: 10 }]);
  t.sees("Rejected: photo.png (over 3 kB), run.exe (unsupported type)");
  expect(state().files).toEqual([{ name: "passport.pdf", size: 2_000 }]);
  t.dropFiles("scan", [{ ...PNG, size: 100 }]);
  expect(state().files).toEqual([{ name: "photo.png", size: 100 }]);
  t.click("Clear Scan");
  expect(state().files).toEqual([]);
  t.audit();
});

test("a disabled FileInput takes nothing", () => {
  const { t, state } = show((_, a) => <FileInput id="scan" label="Scan" disabled onFilesChange={(files) => a.take({ who: "input", files: named(files) })} />);
  t.dropFiles("scan", [PNG]);
  expect(state().who).toBe("");
});

test("the Mac dialog gets types that macOS knows, and files come without their folder", () => {
  expect(dialogTypes([".pdf", "image/*"])).toEqual(["pdf", "public.image"]);
  expect(dialogTypes([".pdf", "application/zip"])).toEqual([]);
  const folder = mkdtempSync(join(tmpdir(), "doomed-files-"));
  writeFileSync(join(folder, "note.txt"), "hello");
  expect(describeFiles([join(folder, "note.txt"), folder, join(folder, "gone.txt")])).toEqual([{ name: "note.txt", size: 5, type: "text/plain" }]);
});

test("the browser gives a drop to the innermost element, without folders, and doesn't open files that miss", () => {
  const scope = globalThis as any;
  const before = [scope.document, scope.addEventListener, scope.removeEventListener];
  const onWindow: Record<string, ((event: any) => void) | undefined> = {};
  const makeElement = (tag: string): any => {
    const listeners: Record<string, (event: any) => void> = {};
    const node: any = {
      nodeType: 1, tagName: tag.toUpperCase(), className: "", style: {}, childNodes: [], parentNode: null, listeners,
      get children() { return node.childNodes; },
      get firstChild() { return node.childNodes[0] ?? null; },
      setAttribute() {}, removeAttribute() {}, getAttribute: () => null,
      appendChild: (child: any) => { child.parentNode = node; node.childNodes.push(child); return child; },
      insertBefore: (child: any, next: any) => { child.parentNode = node; node.childNodes.splice(node.childNodes.indexOf(next) >>> 0, 0, child); return child; },
      removeChild: (child: any) => { node.childNodes = node.childNodes.filter((other: any) => other !== child); return child; },
      addEventListener: (type: string, listener: (event: any) => void) => { listeners[type] = listener; },
      removeEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    };
    return node;
  };
  const root = makeElement("div");
  scope.document = { title: "", activeElement: null, body: makeElement("body"), createElement: makeElement, createTextNode: (textContent: string) => ({ nodeType: 3, textContent, parentNode: null }), getElementById: () => null, addEventListener() {}, removeEventListener() {} };
  scope.addEventListener = (type: string, listener: (event: any) => void) => { onWindow[type] = listener; };
  scope.removeEventListener = (type: string) => { onWindow[type] = undefined; };
  const seen: unknown[] = [];
  const Drop = () => (
    <Surface label="Page" onFiles={(files) => seen.push(["page", files])}>
      <Surface label="Cover" onFiles={(files) => seen.push(["cover", files])} onFilesOver={(over) => seen.push(over)}><Text>Cover</Text></Surface>
    </Surface>
  );
  const stop = mountWebApp(app({ title: "Files", features: [], view: () => <Drop /> }), { root, webMcp: false, syncUrl: false });
  const takers = (node: any): any[] => [...(node.listeners?.drop ? [node] : []), ...(node.childNodes ?? []).flatMap(takers)];
  const send = (type: string, path: any[]) => {
    const event = { type, prevented: false, preventDefault() { event.prevented = true; }, dataTransfer: { types: ["Files"], dropEffect: "", files: [{ ...PNG, path: "/secret" }, { name: "folder", size: 0, type: "" }], items: [{}, { webkitGetAsEntry: () => ({ isDirectory: true }) }] } };
    for (const node of path) node.listeners[type]?.(event);
    onWindow[type]?.(event);
    return [event.prevented, event.dataTransfer.dropEffect];
  };
  try {
    const [page, cover] = takers(root);
    expect(send("dragover", [cover, page])).toEqual([true, "copy"]);
    expect(send("drop", [cover, page])[0]).toBe(true);
    expect(seen).toEqual([true, false, ["cover", [PNG]]]);
    expect(send("dragover", [])).toEqual([true, "none"]);
    expect(send("drop", [])[0]).toBe(true);
    expect(seen.length).toBe(3);
  } finally {
    stop();
    [scope.document, scope.addEventListener, scope.removeEventListener] = before;
  }
});
