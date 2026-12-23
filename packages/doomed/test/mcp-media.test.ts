import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { handleMcpRequest } from "../cli/mcp";
import { loadProject } from "../cli/project";

const SHOP_DIR = resolve(import.meta.dir, "../../../examples/shop");

test.if(process.platform === "darwin")("MCP server exposes semantic markdown map, actions, JPEG/PNG tick shots, animated GIF clips, and save-test", async () => {
  const project = await loadProject(SHOP_DIR);
  const outDir = mkdtempSync(join(tmpdir(), "doomed-mcp-test-"));
  try {
    const init = (await handleMcpRequest(project, { jsonrpc: "2.0", id: 1, method: "initialize", params: {} })) as any;
    expect(init.result.serverInfo.name).toBe("doomed");

    const listed = (await handleMcpRequest(project, { jsonrpc: "2.0", id: 2, method: "tools/list" })) as any;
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
