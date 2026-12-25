/** @jsxImportSource doomed */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serveWeb } from "@doomed/cli/web";
import { app, Canvas, feature, number, Sound, Stack, Text } from "../src";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { Surface } from "@doomed/ui/surface";
import { type AudioNode, followSound } from "@doomed/web/sound";

function audio() {
  const calls: string[] = [];
  const node = {
    src: "",
    currentTime: 0,
    playbackRate: 1,
    volume: 1,
    paused: true,
    ended: false,
    seeking: false,
    readyState: 4,
    play: async () => {
      calls.push("play");
      node.paused = false;
    },
    pause: () => {
      calls.push("pause");
      node.paused = true;
    },
  };
  return { node: node as AudioNode, calls };
}

describe("Sound", () => {
  test("it plays, pauses and goes to another time as the state says", () => {
    const { node, calls } = audio();
    followSound(node, { src: "a.mp3", playing: true, at: 0 });
    // A small difference isn't corrected, because that can be heard.
    followSound(node, { src: "a.mp3", playing: true, at: 0.1 });
    expect(node.currentTime).toBe(0);
    followSound(node, { src: "a.mp3", playing: true, at: 5, rate: 1.5 });
    expect(node.currentTime).toBe(5);
    expect(node.playbackRate).toBe(1.5);
    followSound(node, { src: "a.mp3", playing: false, at: 5 });
    expect(calls).toEqual(["play", "pause"]);
  });

  test("without a time it plays once", () => {
    const { node, calls } = audio();
    followSound(node, { src: "click.wav", playing: true });
    Object.assign(node, { paused: true, ended: true });
    followSound(node, { src: "click.wav", playing: true });
    expect(calls).toEqual(["play"]);
  });

  test("the server sends parts of a file, so that browsers can go to another time", async () => {
    const directory = mkdtempSync(join(tmpdir(), "doomed-sound-"));
    writeFileSync(join(directory, "a.mp3"), "0123456789");
    const server = serveWeb(directory, 0);
    try {
      const part = await fetch(`${server.url}a.mp3`, { headers: { range: "bytes=4-6" } });
      expect([part.status, await part.text(), part.headers.get("content-range")]).toEqual([206, "456", "bytes 4-6/10"]);
      expect((await fetch(`${server.url}a.mp3`, { headers: { range: "bytes=10-" } })).status).toBe(416);
      expect(await (await fetch(`${server.url}a.mp3`)).text()).toBe("0123456789");
    } finally {
      server.stop();
      rmSync(directory, { recursive: true });
    }
  });
});

test("onSize tells how large a stack is, and Sound takes no room", async () => {
  const Room = feature("room", {
    state: { width: number(0), height: number(0) },
    actions: { fit: { input: { width: number(), height: number() }, run: (s, size) => void Object.assign(s, size) } },
    view: (s, a) => (
      <Stack height="fill" gap="none">
        <Sound src="a.mp3" playing={false} />
        <Text>Title</Text>
        <Stack height="fill" onSize={(size) => a.fit(size)}>
          <Canvas label="Room" plain width={s.width || 10} height={s.height || 10} shapes={[]} />
        </Stack>
      </Stack>
    ),
  });
  const engine = new Engine(app({ title: "Room", features: [Room], view: () => <Room /> }));
  const act = (name: string, input: any) => void engine.apply({ type: "action", name, input, by: "person", at: 0, seed: 1 });
  const surface = new Surface({ metrics: estimatedMetrics, width: 500, height: 400, design: { page: 0 }, animate: false, render: () => engine.render(act, () => {}), draw() {}, copy() {} });
  surface.draw();
  await Promise.resolve();
  expect(engine.state.room!.width).toBe(500);
  expect(engine.state.room!.height).toBeGreaterThan(300);
  expect(engine.state.room!.height).toBeLessThan(400);
});

test("The space bar can be a shortcut", () => {
  const Player = feature("player", {
    state: { plays: number(0) },
    actions: { play: { run: (s) => void s.plays++ } },
    shortcuts: { space: (_, a) => a.play() },
    view: () => <Text>Player</Text>,
  });
  const engine = new Engine(app({ title: "Player", features: [Player], view: () => <Player /> }));
  const act = (name: string, input: any) => void engine.apply({ type: "action", name, input, by: "person", at: 0, seed: 1 });
  // Both windows and browsers call this key " ".
  expect(engine.handleShortcut(" ", act)).toBe(true);
  expect(engine.handleShortcut("shift+ ", act)).toBe(false);
  expect(engine.state.player!.plays).toBe(1);
});
