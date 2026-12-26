// Plays what the app's `Sound` elements say. The app's process sends changes, and the window's process plays them, so a
// sound goes on through an update.
import { readFileSync } from "node:fs";
import { flagEnabled } from "@doomed/protocol/flags";
import type { SoundState } from ".";
import { download } from "./remote";

/** Seconds that a sound may be ahead or behind. A jump is louder than a small difference. The same as in browsers. */
const DRIFT = 0.25;
/** The window goes on by itself between two messages, so a time is only news if it's further off than this. */
const NEWS = 0.1;
/** How often the window hears the time anyway. */
const TELL_MS = 1_000;
/** A moving time that stands still for this long means that the app is busy or stopped. */
const STALL_MS = 2_500;
const MAX_DOWNLOADS = 16;

const isRemote = (src: string) => /^https?:/i.test(src);

/** In the app's process: sends the sounds of each screen, but only when they say something new. */
export class SoundSender {
  private told: { sound: SoundState; at: number }[] | undefined;

  constructor(
    private readonly send: (sounds: SoundState[]) => void,
    private readonly now: () => number = () => performance.now(),
  ) {}

  update(sounds: SoundState[]): void {
    if (!flagEnabled("native_sound")) return;
    const time = this.now();
    const { told } = this;
    // The first time also without sounds, because the version before this one can have had some.
    if (told && told.length === sounds.length && sounds.every((sound, index) => !this.isNews(told[index]!, sound, time))) return;
    this.told = sounds.map((sound) => {
      const before = told?.find((other) => other.sound.id === sound.id);
      // A time that stays the same is where the sound started.
      return { sound, at: before && before.sound.at === sound.at ? before.at : time };
    });
    this.send(sounds.map((sound) => {
      const isKnown = told?.some((other) => other.sound.id === sound.id && other.sound.src === sound.src);
      const data = isKnown ? undefined : this.read(sound.src);
      return data ? { ...sound, data } : sound;
    }));
  }

  private isNews({ sound: before, at }: { sound: SoundState; at: number }, sound: SoundState, time: number): boolean {
    if (before.id !== sound.id || before.src !== sound.src || before.playing !== sound.playing || before.rate !== sound.rate || before.volume !== sound.volume) return true;
    if (before.at === sound.at) return false;
    if (before.at === undefined || sound.at === undefined || !sound.playing) return true;
    const expected = before.at + ((time - at) / 1000) * (sound.rate ?? 1);
    return time - at >= TELL_MS || Math.abs(sound.at - expected) > NEWS;
  }

  /** The window's process can be of an older version, without this version's files in it. */
  private read(src: string): Uint8Array | undefined {
    if (isRemote(src) || src.startsWith("data:")) return undefined;
    try {
      return readFileSync(src);
    } catch (error) {
      console.error(`The sound "${src}" can't be read.`, error);
      return undefined;
    }
  }
}

/** One open sound file. */
export interface Player {
  /** In seconds. */
  readonly duration: number;
  /** Also false after the end. */
  readonly isPlaying: boolean;
  time: number;
  play(): void;
  pause(): void;
  set(rate: number, volume: number): void;
  close(): void;
}

interface Playing {
  sound: SoundState;
  /** When its `at` came. */
  since: number;
  /** When the last message with it came. */
  heard: number;
  /** Its `at` changes while it plays, so the app counts the time. */
  isCounted: boolean;
  phase: "waiting" | "playing" | "paused" | "ended";
  player?: Player;
}

/** In the window's process. */
export class SoundPlayers {
  private readonly all = new Map<string, Playing>();
  private readonly downloads = new Map<string, Promise<Uint8Array>>();
  private timer: Timer | undefined;

  constructor(
    /** Throws if it isn't a sound that the computer can play. */
    private readonly open: (data: Uint8Array) => Player,
    private readonly now: () => number = () => performance.now(),
    private readonly load: (url: string) => Promise<Uint8Array> = download,
  ) {}

  /** These are all sounds that there are now. */
  set(sounds: SoundState[]): void {
    const now = this.now();
    for (const [id, { sound, player }] of this.all) {
      if (sounds.some((other) => other.id === id && other.src === sound.src)) continue;
      player?.close();
      this.all.delete(id);
    }
    for (const { data, ...sound } of sounds) {
      const known = this.all.get(sound.id);
      if (known) {
        const isNewTime = known.sound.at !== sound.at || known.sound.playing !== sound.playing || known.sound.rate !== sound.rate;
        if (known.sound.at !== sound.at && known.sound.playing && sound.playing) known.isCounted = true;
        if (isNewTime) known.since = now;
        Object.assign(known, { sound, heard: now });
        this.follow(known, isNewTime);
      } else {
        const made: Playing = { sound, since: now, heard: now, isCounted: false, phase: "waiting" };
        this.all.set(sound.id, made);
        this.start(made, data);
      }
    }
    this.watch();
  }

  /** Stops everything. */
  close(): void {
    clearTimeout(this.timer);
    for (const { player } of this.all.values()) player?.close();
    this.all.clear();
  }

  private start(playing: Playing, data: Uint8Array | undefined): void {
    const { src } = playing.sound;
    const ready = (bytes: Uint8Array) => {
      // It can be gone since then.
      if (this.all.get(playing.sound.id) !== playing) return;
      playing.player = this.open(bytes);
      this.follow(playing, true);
    };
    const failed = (error: unknown) => console.error(`The sound "${src.slice(0, 200)}" can't be played.`, error);
    if (isRemote(src)) return void this.downloaded(src).then(ready).catch(failed);
    try {
      const bytes = data ?? (src.startsWith("data:") ? bytesOf(src) : undefined);
      // The app's process already said why.
      if (bytes) ready(bytes);
    } catch (error) {
      failed(error);
    }
  }

  private downloaded(url: string): Promise<Uint8Array> {
    const found = this.downloads.get(url) ?? this.load(url);
    // The one that was used last goes last, and the first one goes away.
    this.downloads.delete(url);
    this.downloads.set(url, found);
    if (this.downloads.size > MAX_DOWNLOADS) this.downloads.delete(this.downloads.keys().next().value!);
    // So that the next one tries again.
    found.catch(() => this.downloads.get(url) === found && this.downloads.delete(url));
    return found;
  }

  /** The app's `at` leads. */
  private follow(playing: Playing, isNewTime: boolean): void {
    const { player, sound } = playing;
    if (!player) return;
    const { at, rate = 1, volume = 1 } = sound;
    player.set(rate, volume);
    if (playing.phase === "playing" && !player.isPlaying) playing.phase = "ended";
    // Before the time changes, or a short piece from the new time can be heard.
    if (!sound.playing && playing.phase === "playing") {
      player.pause();
      playing.phase = "paused";
    }
    const time = at === undefined ? undefined : at + (sound.playing ? ((this.now() - playing.since) / 1000) * rate : 0);
    if (time !== undefined && isNewTime) {
      const allowed = sound.playing ? DRIFT * rate : 0.01;
      const isBeforeEnd = time < player.duration - (playing.phase === "ended" ? allowed : 0);
      if (isBeforeEnd && (playing.phase === "ended" || Math.abs(player.time - time) > allowed)) {
        player.time = Math.max(0, time);
        if (playing.phase === "ended") playing.phase = "paused";
      } else if (!isBeforeEnd && playing.phase !== "playing") playing.phase = "ended";
    }
    if (sound.playing && (playing.phase === "waiting" || playing.phase === "paused")) {
      player.play();
      playing.phase = "playing";
    }
  }

  /** Pauses a sound whose time the app no longer counts, such as when it hangs. The next message starts it again. */
  private watch(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    const now = this.now();
    let next = Infinity;
    for (const playing of this.all.values()) {
      if (!playing.isCounted || playing.phase !== "playing" || !playing.player) continue;
      const left = playing.heard + STALL_MS - now;
      if (left > 0) next = Math.min(next, left);
      else {
        playing.player.pause();
        playing.phase = "paused";
      }
    }
    if (next < Infinity) this.timer = setTimeout(() => this.watch(), next);
  }
}

function bytesOf(url: string): Uint8Array {
  const comma = url.indexOf(",");
  const isBase64 = url.slice(0, comma).endsWith(";base64");
  return Buffer.from(isBase64 ? url.slice(comma + 1) : decodeURIComponent(url.slice(comma + 1)), isBase64 ? "base64" : "latin1");
}
