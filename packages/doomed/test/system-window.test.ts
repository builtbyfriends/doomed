// What a window on Windows and Linux draws and copies, read back from the screen and the clipboard.
import { dlopen } from "bun:ffi";
import { expect, test } from "bun:test";
import type { AppWindow, InputEvent, Shape } from "@doomed/window";
import { waitFor } from "./wait";

const WHITE = { light: 0xffffff, dark: 0xffffff };
const size = { width: 400, height: 300 };

test.if(process.platform === "win32")("Windows shows fills, see-through colors, gradients, shadows and clips", async () => {
  const { openWindow } = await import("@doomed/window/windows");
  const window = openWindow({ title: "Doomed drawing test", ...size, background: WHITE }, () => {});
  const { symbols: user32 } = dlopen("user32.dll", {
    FindWindowW: { args: ["ptr", "ptr"], returns: "ptr" },
    GetDC: { args: ["ptr"], returns: "ptr" },
  });
  const { symbols: gdi32 } = dlopen("gdi32.dll", { GetPixel: { args: ["ptr", "i32", "i32"], returns: "u32" } });
  const screen = user32.GetDC(user32.FindWindowW(null, Buffer.from("Doomed drawing test\0", "utf16le")));
  const at = (x: number, y: number) => {
    const bgr = gdi32.GetPixel(screen, x, y);
    return [bgr & 255, (bgr >> 8) & 255, (bgr >> 16) & 255] as const;
  };
  const shapes: Shape[] = [
    { x: 10, y: 10, width: 80, height: 40, points: [0, 0, 80, 0, 40, 40], stroke: 0, color: 0, fill: 0x00aa00 },
    { x: 100, y: 10, width: 40, height: 40, color: 0xff0000, alpha: 0.5 },
    { x: 150, y: 10, width: 100, height: 40, color: 0xff0000, gradient: { to: 0x0000ff, angle: 90 } },
    { x: 260, y: 10, width: 100, height: 40, color: 0x0000ff, clip: { x: 260, y: 10, width: 50, height: 40 } },
    { x: 20, y: 100, width: 80, height: 40, color: 0xffffff, radius: 6, shadow: "lg" },
  ];
  window.draw(shapes);
  void window.run();
  await waitFor("the triangle", () => at(50, 20)[1] === 0xaa || undefined);
  expect(at(50, 20)).toEqual([0, 0xaa, 0]);
  expect(at(120, 30)[1]).toBeCloseTo(128, -1);
  expect(at(155, 30)[0]).toBeGreaterThan(200);
  expect(at(245, 30)[2]).toBeGreaterThan(200);
  expect(at(300, 30)).toEqual([0, 0, 255]);
  expect(at(330, 30)).toEqual([255, 255, 255]);
  expect(at(60, 146)[0]).toBeLessThan(250);
});

test.if(process.platform === "linux" && Boolean(process.env.DISPLAY))("text goes from one Linux window to another, and a long one too", async () => {
  const { openWindow } = await import("@doomed/window/linux");
  const { symbols: x11 } = dlopen("libX11.so.6", { XOpenDisplay: { args: ["ptr"], returns: "ptr" } });
  expect(x11.XOpenDisplay(null)).not.toBeNull();
  const events: InputEvent[] = [];
  const open = (onEvent: (event: InputEvent) => void) => openWindow({ title: "Copy", ...size, background: WHITE }, onEvent);
  const [from, to]: AppWindow[] = [open(() => {}), open((event) => events.push(event))];
  void from!.run();
  void to!.run();
  for (const text of ["crème 日本 😀", "a long text ".repeat(30_000)]) {
    from!.copy(text);
    events.length = 0;
    to!.post({ type: "key", key: "v", text: "", shift: false, option: false, command: true });
    expect(await waitFor("the text", () => events.find((event) => event.type === "paste"))).toEqual({ type: "paste", text });
  }
});
