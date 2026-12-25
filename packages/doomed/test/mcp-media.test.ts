import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { handleMcpRequest } from "@doomed/cli/mcp";
import { loadProject } from "@doomed/cli/project";

const SHOP_DIR = resolve(import.meta.dir, "../../../examples/shop");

test("MCP server exposes semantic markdown map, actions, assert, and save-test headlessly", async () => {
  const project = await loadProject(SHOP_DIR);
  const outDir = join(SHOP_DIR, "dist", "mcp-headless-test");
  mkdirSync(outDir, { recursive: true });
  try {
    const init = (await handleMcpRequest(project, { jsonrpc: "2.0", id: 1, method: "initialize", params: {} })) as any;
    expect(init.result.serverInfo.name).toBe("doomed");

    const listed = (await handleMcpRequest(project, { jsonrpc: "2.0", id: 2, method: "tools/list" }, { mode: "full" })) as any;
    const names = listed.result.tools.map((t: any) => t.name);
    expect(names).toContain("doomed_map");
    expect(names).toContain("doomed_shot");
    expect(names).toContain("doomed_clip");
    expect(names).toContain("doomed_save_test");

    await handleMcpRequest(project, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "doomed_reset", arguments: {} } });
    const mapRes = (await handleMcpRequest(project, { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "doomed_map", arguments: {} } })) as any;
    expect(mapRes.result.isError).toBeUndefined();
    const md: string = mapRes.result.content[0].text;
    expect(md).toContain("# Shop");
    expect(md).toContain("Input **Search**: *empty*");
    expect(md).toContain("Button **Add Mug**");

    await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "doomed_press", arguments: { label: "Add Mug" } },
    });
    await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "doomed_assert", arguments: { text: "Mug", in: "Cart" } },
    });

    // Export recorded session as a deterministic test file.
    const testPath = join(outDir, "recorded.test.ts");
    const saveRes = (await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 9,
      method: "tools/call",
      params: { name: "doomed_save_test", arguments: { file: testPath, name: "MCP cart flow" } },
    })) as any;
    expect(saveRes.result.isError).toBeUndefined();
    const saved = readFileSync(testPath, "utf8");
    expect(saved).toContain('import { test } from "doomed/test";');
    expect(saved).toContain('t.press("Add Mug");');
    expect(saved).toContain('t.sees("Mug", "Cart");');
  } finally {
    rmSync(outDir, { recursive: true, force: true });
    rmSync(join(SHOP_DIR, "dist"), { recursive: true, force: true });
  }
});

test.if(process.platform === "darwin")("MCP server renders headless JPEG/PNG tick shots and animated GIF clips on macOS", async () => {
  const project = await loadProject(SHOP_DIR);
  const outDir = join(SHOP_DIR, "dist", "mcp-media-test");
  mkdirSync(outDir, { recursive: true });
  try {
    await handleMcpRequest(project, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "doomed_reset", arguments: {} } });
    await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "doomed_press", arguments: { label: "Add Mug" } },
    });

    // Headless JPEG snapshot returned inline as base64 + saved to file.
    const jpgPath = join(outDir, "shop.jpg");
    const shotRes = (await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "doomed_shot", arguments: { format: "jpeg", theme: "dark", file: jpgPath } },
    })) as any;
    expect(shotRes.result.isError).toBeUndefined();
    const imgContent = shotRes.result.content[0];
    expect(imgContent.type).toBe("image");
    expect(imgContent.mimeType).toBe("image/jpeg");
    const jpgBytes = Buffer.from(imgContent.data, "base64");
    expect(jpgBytes[0]).toBe(0xff);
    expect(jpgBytes[1]).toBe(0xd8);
    expect(jpgBytes[2]).toBe(0xff);
    expect(jpgBytes.byteLength).toBeGreaterThan(2_000);

    // Animated GIF across ticks 0..4.
    const gifPath = join(outDir, "shop.gif");
    const clipRes = (await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 8,
      method: "tools/call",
      params: { name: "doomed_clip", arguments: { file: gifPath, from: 0, to: 4, fps: 4, theme: "dark" } },
    })) as any;
    expect(clipRes.result.isError).toBeUndefined();
    const gifBytes = readFileSync(gifPath);
    expect(gifBytes.subarray(0, 4).toString("ascii")).toBe("GIF8");
    expect(gifBytes.includes(Buffer.from("NETSCAPE2.0"))).toBe(true);
    expect(gifBytes.byteLength).toBeGreaterThan(2_000);
  } finally {
    rmSync(outDir, { recursive: true, force: true });
    rmSync(join(SHOP_DIR, "dist"), { recursive: true, force: true });
  }
});

test("MCP file-writing tools reject paths outside project.directory and reload edited app code", async () => {
  const base = mkdtempSync(join(tmpdir(), "doomed-mcp-sec-"));
  const projDir = join(base, "proj");
  const outsideFile = join(base, "escaped.test.ts");
  try {
    mkdirSync(join(projDir, "src"), { recursive: true });
    mkdirSync(join(projDir, "node_modules"), { recursive: true });
    symlinkSync(resolve(import.meta.dir, ".."), join(projDir, "node_modules/doomed"), "dir");
    writeFileSync(
      join(projDir, "doomed.config.ts"),
      `export default { id: "com.test.mcp", name: "McpTest", version: "1.0.0", entry: "src/app.tsx", window: { width: 400, height: 300 } };\n`,
    );
    const appPath = join(projDir, "src/app.tsx");
    const renderApp = (heading: string) =>
      `/** @jsxImportSource doomed */\nimport { app, feature, Text } from "doomed";\nconst Main = feature("main", { state: {}, actions: {}, view: () => <Text>${heading}</Text> });\nexport default app({ title: "McpTest", features: [Main], view: () => <Main /> });\n`;
    writeFileSync(appPath, renderApp("VERSION_ONE"));

    const project = await loadProject(projDir);
    await handleMcpRequest(project, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "doomed_reset", arguments: {} } });

    const firstMap = (await handleMcpRequest(project, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "doomed_map", arguments: {} } })) as any;
    expect(firstMap.result.content[0].text).toContain("VERSION_ONE");

    // Record a real step so doomed_save_test actually attempts to write the file!
    await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 21,
      method: "tools/call",
      params: { name: "doomed_assert", arguments: { text: "VERSION_ONE" } },
    });

    // 1. Path traversal / outside-project writes must be blocked!
    const badSave = (await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "doomed_save_test", arguments: { file: "../escaped.test.ts", name: "evil" } },
    })) as any;
    expect(badSave.result.isError).toBe(true);
    expect(existsSync(outsideFile)).toBe(false);

    const absSave = (await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "doomed_save_test", arguments: { file: outsideFile, name: "evil" } },
    })) as any;
    expect(absSave.result.isError).toBe(true);
    expect(existsSync(outsideFile)).toBe(false);

    // 2. Editing the app source must be reflected on the next MCP call (no stale ESM module cache)
    writeFileSync(appPath, renderApp("VERSION_TWO"));
    const secondMap = (await handleMcpRequest(project, { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "doomed_map", arguments: {} } })) as any;
    expect(secondMap.result.content[0].text).toContain("VERSION_TWO");
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
