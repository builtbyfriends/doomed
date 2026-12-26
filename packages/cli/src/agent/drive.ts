// Lets an agent use the app that is open now. The other commands work on a copy without a window.
import { createConnection, type Socket } from "node:net";
import { drivePath } from "@doomed/ui/drive-socket";
import type { DriveCommand, DriveReply } from "@doomed/ui/inspect/drive";
import { withRemoteImages } from "@doomed/window/remote";
import { Viewport } from "@doomed/window/viewport";
import type { Project } from "../project";
import { linesOf } from "@doomed/ui/kit/path";
import { openPictures } from "./picture";

export const DRIVE_USAGE = `  drive screen                   What the window shows. With --in "Group", all of that group
  drive map                      Semantic Markdown UI map of the running app
  drive diff [--since N]         Incremental semantic diff since the last map/diff or revision N
  drive rev                      Current semantic UI revision number (for --revision fencing)
  drive audit                    Audit the live window for overlaps, overflow, contrast, and layout shift
  drive perf                     Live frame timings (p50/p95/p99), redraw stats, memory, and perf warnings
  drive find "text"              What has this text anywhere on the screen, also outside of the window
  drive goto "Name"              Scroll to an element at once, and flash it
  drive flash "Name"             Point out an element
  drive style "Name" color=danger  Change how it looks: color, size, gap or direction, or none
  drive move|hover|drag          Glide the legible physics Agent Cursor to a control or "x,y", hover, or drag
  drive press|type|submit|choose|draw|do|state|outline   As above, but the person sees it happen
  drive wait [ms|--text "..."|--no-text "..."|--idle|--synced]  Wait for time or UI condition (--timeout ms)
  drive shot file.png|jpg        A picture of the window (macOS)
              --in "Group"  --nth 2  --pace 30  --revision N  --json
  drive                          Without a command: does each line of the input as soon as it arrives`;

export interface DriveOptions {
  in?: string;
  nth?: number;
  pace?: number;
  revision?: number;
  since?: number;
  timeout?: number;
  text?: string;
  noText?: string;
  idle?: boolean;
  synced?: boolean;
  json?: boolean;
}

/** An update replaces the process that listens. */
const RECONNECT_MS = 5_000;
const RETRY_MS = 50;
/** An update takes less than this, so a longer wait probably means that no app is open. */
const SILENT_MS = 500;

class Connection {
  private rest = "";
  private readonly waiting: PromiseWithResolvers<DriveReply>[] = [];

  private constructor(private readonly socket: Socket) {
    socket.setEncoding("utf8");
    socket.on("data", (text: string) => {
      const lines = (this.rest + text).split("\n");
      this.rest = lines.pop()!;
      for (const line of lines) this.waiting.shift()?.resolve(JSON.parse(line));
    });
    socket.on("error", () => {});
    socket.on("close", () => {
      for (const { reject } of this.waiting.splice(0)) reject(new Error("The app closed or was updated during this. Look at the screen to see how far it came"));
    });
  }

  static async open(project: Project): Promise<Connection> {
    const start = performance.now();
    let isTold = false;
    for (;;) {
      const socket = createConnection(drivePath(project.config.id));
      const { promise, resolve } = Promise.withResolvers<boolean>();
      socket.once("connect", () => resolve(true));
      socket.once("error", () => resolve(false));
      if (await promise) return new Connection(socket);
      const waited = performance.now() - start;
      if (waited > RECONNECT_MS) throw new Error(`${project.config.name} isn't open to agents. Open it with: doomed start`);
      if (waited > SILENT_MS && !isTold) {
        isTold = true;
        console.error(`${project.config.name} isn't open. Waiting up to ${RECONNECT_MS / 1000} seconds for it`);
      }
      await Bun.sleep(RETRY_MS);
    }
  }

  get isOpen(): boolean {
    return !this.socket.destroyed && this.socket.writable;
  }

  send(command: DriveCommand): Promise<DriveReply> {
    const reply = Promise.withResolvers<DriveReply>();
    this.waiting.push(reply);
    this.socket.write(`${JSON.stringify(command)}\n`);
    return reply.promise;
  }

  close(): void {
    this.socket.destroy();
  }
}

function buildCommand(words: string[], options: DriveOptions): DriveCommand {
  const [command = "", ...rest] = words;
  const { in: within, nth, pace, revision, since, timeout, text, noText, idle, synced, json } = options;
  return {
    command,
    args: rest,
    ...(within !== undefined && { within }),
    ...(nth !== undefined && { nth }),
    ...(pace !== undefined && { pace }),
    ...(revision !== undefined && { revision }),
    ...(since !== undefined && { sinceRevision: since }),
    ...(timeout !== undefined && { timeout }),
    ...(text !== undefined && { text }),
    ...(noText !== undefined && { noText }),
    ...(idle && { idle }),
    ...(synced && { synced }),
    ...(json && { json }),
    ...(command === "draw" && rest[1] !== undefined && { lines: linesOf(rest[1]) }),
  };
}

/** Sends a single command to the running app and returns its raw `DriveReply` (used by MCP). */
export async function driveOnce(project: Project, args: string[], options: DriveOptions = {}): Promise<DriveReply> {
  const connection = await Connection.open(project);
  try {
    return await connection.send(buildCommand(args, options));
  } finally {
    connection.close();
  }
}

/** Renders a `DriveReply["picture"]` payload into PNG or JPEG bytes. */
export async function renderPictureBytes(
  { shapes, page, size }: NonNullable<DriveReply["picture"]>,
  format: "png" | "jpeg" = "png",
): Promise<Uint8Array> {
  const { shapesToImage } = await openPictures();
  // Restore packed Canvas batch byte arrays that crossed JSON IPC as plain objects/arrays.
  const hydrated = shapes.map((s) => {
    if ("batch" in s && s.data && !(s.data instanceof Uint8Array)) {
      const raw = s.data as unknown;
      const bytes =
        typeof raw === "string"
          ? new Uint8Array(Buffer.from(raw, "base64"))
          : Array.isArray(raw)
            ? new Uint8Array(raw)
            : new Uint8Array(Object.values(raw as Record<string, number>));
      return { ...s, data: bytes };
    }
    return s;
  });
  const viewport = new Viewport(() => {});
  viewport.draw(hydrated, page, size.height);
  return shapesToImage(await withRemoteImages(viewport.shapes(size.height)), size, page.background!, format);
}

export async function drive(project: Project, args: string[], options: DriveOptions): Promise<boolean> {
  let connection = await Connection.open(project);
  const perform = async (words: string[], options: DriveOptions): Promise<boolean> => {
    if (!connection.isOpen) connection = await Connection.open(project);
    const [, ...rest] = words;
    const reply = await connection.send(buildCommand(words, options));
    if (reply.picture) await savePicture(reply.picture, rest[0]);
    else if (options.json) console.log(JSON.stringify(reply.data ?? { ok: !reply.failed, text: reply.text, revision: reply.revision, ...(reply.stale && { stale: true }) }));
    else console.log(reply.text);
    return !reply.failed;
  };
  try {
    if (args.length > 0) return await perform(args, options);
    let allWorked = true;
    for await (const line of console) {
      const { words, options } = parseLine(line);
      if (words.length === 0) continue;
      console.log(`> ${line.trim()}`);
      const worked = await perform(words, options).catch((error: Error) => {
        console.log(error.message);
        return false;
      });
      allWorked &&= worked;
    }
    return allWorked;
  } finally {
    connection.close();
  }
}

async function savePicture(picture: NonNullable<DriveReply["picture"]>, file = "screen.png"): Promise<void> {
  const format = /\.jpe?g$/i.test(file) ? "jpeg" : "png";
  await Bun.write(file, await renderPictureBytes(picture, format));
  console.log(file);
}

const BOOL_FLAGS = new Set(["idle", "synced", "json"]);

/** Splits a line as a shell does. */
export function parseLine(line: string): { words: string[]; options: DriveOptions } {
  const words: string[] = [];
  const options: Record<string, string | boolean> = {};
  let option: string | undefined;
  if (line.trim().startsWith("#")) return { words, options: {} };
  for (const [, double, single, plain] of line.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g)) {
    const word = double !== undefined ? double.replace(/\\(["\\])/g, "$1") : (single ?? plain!);
    if (option !== undefined) {
      options[option] = word;
      option = undefined;
    } else if (plain?.startsWith("--")) {
      const flag = plain.slice(2);
      if (BOOL_FLAGS.has(flag)) options[flag] = true;
      else option = flag;
    } else words.push(word);
  }
  const strOf = (v: string | boolean | undefined) => (typeof v === "string" ? v : undefined);
  const numOf = (v: string | boolean | undefined) => (typeof v === "string" ? Number(v) : undefined);
  return {
    words,
    options: {
      in: strOf(options.in),
      nth: numOf(options.nth),
      pace: numOf(options.pace),
      revision: numOf(options.revision),
      since: numOf(options.since),
      timeout: numOf(options.timeout),
      text: strOf(options.text),
      noText: strOf(options["no-text"]),
      idle: Boolean(options.idle),
      synced: Boolean(options.synced),
      json: Boolean(options.json),
    },
  };
}
