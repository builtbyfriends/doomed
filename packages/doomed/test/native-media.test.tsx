/** @jsxImportSource doomed */
// Sounds and images from the web in native windows: what the app sends, and what the window does with it.
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configureFlags } from "@doomed/protocol/flags";
import { Surface } from "@doomed/ui/surface";
import type { ImageShape, Shape, SoundState } from "@doomed/window";
import { arrivedImage, RemoteImages, withRemoteImages } from "@doomed/window/remote";
import { type Player, SoundPlayers, SoundSender } from "@doomed/window/sounds";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { app, feature, flag, number, Overlay, Sound, Stack, Text } from "../src";

const directory = mkdtempSync(join(tmpdir(), "doomed-media-"));
const file = join(directory, "a.mp3");
writeFileSync(file, "sound");
afterAll(() => rmSync(directory, { recursive: true }));
const turn = () => Bun.sleep(0);

/** A sound of 10 seconds that plays while the clock runs. */
function speaker() {
  const calls: string[] = [];
  const clock = { now: 0 };
  let [time, startedAt, rate, isOn] = [0, 0, 1, false];
  const position = () => (isOn ? time + ((clock.now - startedAt) / 1000) * rate : time);
  const player: Player = {
    duration: 10,
    get isPlaying() {
      if (isOn && position() >= 10) [isOn, time] = [false, 0];
      return isOn;
    },
    get time() {
      return position();
    },
    set time(to) {
      calls.push(`to ${Math.round(to * 100) / 100}`);
      [time, startedAt] = [to, clock.now];
    },
    play: () => void (calls.push("play"), (startedAt = clock.now), (isOn = true)),
    pause: () => void (calls.push("pause"), (time = position()), (isOn = false)),
    set: (to) => void ([time, startedAt, rate] = [position(), clock.now, to]),
    close: () => void calls.push("close"),
  };
  const players = new SoundPlayers(() => player, () => clock.now, async () => new Uint8Array(1));
  const data = new Uint8Array(1);
  const say = (sound: Partial<SoundState> | null, now = clock.now) => {
    clock.now = now;
    players.set(sound ? [{ id: "a", src: "a.mp3", playing: true, data, ...sound }] : []);
    return calls.splice(0);
  };
  return { say, players, clock, calls };
}

describe("a sound in a window", () => {
  test("it plays, pauses, goes to another time and stops as the app says", () => {
    const { say } = speaker();
    expect(say({ at: 2 })).toEqual(["to 2", "play"]);
    // A small difference isn't corrected, because that can be heard.
    expect(say({ at: 3.1 }, 1_000)).toEqual([]);
    expect(say({ at: 7 }, 2_000)).toEqual(["to 7"]);
    expect(say({ at: 7, playing: false })).toEqual(["pause"]);
    expect(say({ at: 1, playing: false })).toEqual(["to 1"]);
    expect(say({ at: 1 })).toEqual(["play"]);
    expect(say(null)).toEqual(["close"]);
  });

  test("it's silent before it goes to the time where the app paused", () => {
    const { say } = speaker();
    say({ at: 0 });
    expect(say({ at: 1.1, playing: false }, 1_000)).toEqual(["pause", "to 1.1"]);
  });

  test("without a time it plays once", () => {
    const { say } = speaker();
    expect(say({})).toEqual(["play"]);
    expect(say({ volume: 0.5 }, 11_000)).toEqual([]);
    expect(say({ volume: 1 }, 12_000)).toEqual([]);
  });

  test("a time that stays the same is where it starts", () => {
    const { say } = speaker();
    expect(say({ at: 4 })).toEqual(["to 4", "play"]);
    expect(say({ at: 4, volume: 0.5 }, 3_000)).toEqual([]);
  });

  test("after the end, an earlier time plays it again", () => {
    const { say } = speaker();
    say({ at: 9 });
    expect(say({ at: 10.5 }, 1_500)).toEqual([]);
    expect(say({ at: 3 }, 2_000)).toEqual(["to 3", "play"]);
  });

  test("it pauses when the app stops counting, and goes on with it", async () => {
    const { say, players, clock, calls } = speaker();
    say({ at: 0 });
    say({ at: 1 }, 1_000);
    clock.now = 4_000;
    (players as any).watch();
    expect(calls.splice(0)).toEqual(["pause"]);
    expect(say({ at: 1.1 }, 9_000)).toEqual(["to 1.1", "play"]);
    players.close();
  });

  test("one from the web starts where the app is when it arrives", async () => {
    const { say, clock, calls } = speaker();
    expect(say({ src: "https://example.com/a.mp3", data: undefined, at: 1 })).toEqual([]);
    clock.now = 2_000;
    await turn();
    expect(calls).toEqual(["to 3", "play"]);
  });
});

describe("what the app tells about its sounds", () => {
  const start = () => {
    const sent: SoundState[][] = [];
    const clock = { now: 0 };
    const sender = new SoundSender((sounds) => void sent.push(sounds), () => clock.now);
    const say = (sound: Partial<SoundState>, now: number) => {
      clock.now = now;
      sender.update([{ id: "a", src: file, playing: true, ...sound }]);
      return sent.splice(0);
    };
    return { say, sender, sent };
  };

  test("the file goes along once, and the time only when it's news", () => {
    const { say } = start();
    expect(say({ at: 0 }, 0)[0]![0]!.data).toEqual(Buffer.from("sound"));
    for (let now = 16; now < 1_000; now += 16) expect(say({ at: now / 1000 }, now)).toEqual([]);
    expect(say({ at: 1 }, 1_000)).toEqual([[{ id: "a", src: file, playing: true, at: 1 }]]);
    expect(say({ at: 5 }, 1_016)).toHaveLength(1);
    expect(say({ at: 5, playing: false }, 1_032)).toHaveLength(1);
    expect(say({ at: 5, playing: false }, 9_000)).toEqual([]);
  });

  test("a new version says that it has no sounds, once", () => {
    const { sender, sent } = start();
    sender.update([]);
    sender.update([]);
    expect(sent).toEqual([[]]);
  });

  test("without the flag, it says nothing", () => {
    configureFlags({ channel: "stable" });
    try {
      expect(start().say({}, 0)).toEqual([]);
    } finally {
      configureFlags({ channel: "local" });
    }
  });

  test("a sound keeps its name when something else comes, and another key is another sound", () => {
    const Room = feature("room", {
      state: { clicks: number(1), isNew: flag(false) },
      actions: { click: { run: (s) => void s.clicks++ }, add: { run: (s) => void (s.isNew = true) } },
      view: (s) => (
        <Stack>
          {s.isNew && <Text>New</Text>}
          {s.isNew && <Sound src="new.mp3" playing />}
          <Stack><Sound src="voice.mp3" playing={false} at={2} rate={1.5} /></Stack>
          <Sound key={`click-${s.clicks}`} src="click.mp3" playing volume={0.5} />
          <Overlay kind="modal" label="Closed" open={false}><Sound src="closed.mp3" playing /></Overlay>
        </Stack>
      ),
    });
    const engine = new Engine(app({ title: "Room", features: [Room], view: () => <Room /> }));
    const act = (name: string) => void engine.apply({ type: "action", name, input: {}, by: "person", at: 0, seed: 1 });
    let sounds: SoundState[] = [];
    const surface = new Surface({ metrics: estimatedMetrics, width: 500, height: 400, render: () => engine.render(() => {}, () => {}), draw() {}, copy() {}, onSounds: (all) => void (sounds = all) });
    const names = () => (surface.draw(), sounds.map(({ id }) => id));
    expect(names()).toEqual(["voice.mp3", "click-1/click.mp3"]);
    expect(sounds[0]).toMatchObject({ src: "voice.mp3", playing: false, at: 2, rate: 1.5 });
    act("room.click");
    expect(names()).toEqual(["voice.mp3", "click-2/click.mp3"]);
    act("room.add");
    expect(names()).toEqual(["new.mp3", "voice.mp3", "click-2/click.mp3"]);
    surface.close();
  });
});

describe("an image from the web in a window", () => {
  const imageOf = (image: string): ImageShape => ({ x: 0, y: 0, width: 10, height: 10, image, fit: "cover" });
  const url = "https://example.com/a.png";
  const nameIn = (shapes: Shape[]) => (shapes[0] as ImageShape).image;

  test("it gets another name when it arrives, and the window draws again", async () => {
    let [draws, loads] = [0, 0];
    const images = new RemoteImages(() => void draws++, () => 0, async () => (loads++, new Uint8Array([1, 2])));
    const waiting = nameIn(images.place([imageOf(url)]));
    expect(arrivedImage(waiting)).toBeUndefined();
    images.place([imageOf(url)]);
    await turn();
    expect([draws, loads]).toEqual([1, 1]);
    const name = nameIn(images.place([imageOf(url)]));
    expect(name).not.toBe(waiting);
    expect(arrivedImage(name)).toEqual(new Uint8Array([1, 2]));
    // So that nothing is drawn again.
    expect(nameIn(images.place([imageOf(url)]))).toBe(name);
  });

  test("shapes without one stay as they are", () => {
    const shapes = [imageOf("a.png"), imageOf("data:image/png;base64,AA==")];
    expect(new RemoteImages(() => {}).place(shapes)).toBe(shapes);
  });

  test("after a failure, it tries again later", async () => {
    let loads = 0;
    const clock = { now: 0 };
    const images = new RemoteImages(() => {}, () => clock.now, async () => { loads++; throw new Error("No network"); });
    const { error } = console;
    console.error = () => {};
    try {
      for (const now of [0, 1_000, 31_000]) {
        clock.now = now;
        images.place([imageOf(url)]);
        await turn();
      }
    } finally {
      console.error = error;
    }
    expect(loads).toBe(2);
  });

  test("images that no longer show go when there are too many", async () => {
    const images = new RemoteImages(() => {}, () => 0, async () => new Uint8Array(40 * 1024 * 1024));
    images.place([imageOf(url)]);
    await turn();
    const first = nameIn(images.place([imageOf(url)]));
    images.place([imageOf(`${url}?2`)]);
    await turn();
    const second = nameIn(images.place([imageOf(`${url}?2`)]));
    expect(arrivedImage(first)).toBeUndefined();
    expect(arrivedImage(second)).toBeDefined();
  });

  test("a picture without a window waits for it", async () => {
    using server = Bun.serve({ port: 0, fetch: ({ url }) => (url.endsWith("a.png") ? new Response("image") : new Response(null, { status: 404 })) });
    const shapes = await withRemoteImages([imageOf(`${server.url}a.png`), imageOf(`${server.url}b.png`)]);
    expect((shapes[0] as ImageShape).image).toBe(`data:;base64,${btoa("image")}`);
    expect((shapes[1] as ImageShape).image).toBe(`${server.url}b.png`);
  });
});
