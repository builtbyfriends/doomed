// Lets an agent use the app that is open now. The other commands work on a copy without a window.
import { createConnection, type Socket } from "node:net";
import { drivePath } from "../../src/drive-socket";
import type { DriveCommand, DriveReply } from "../../src/ui/drive";
import { Viewport } from "../../src/window/viewport";
import type { Project } from "../project";
import { linesOf } from "./path";

export const DRIVE_USAGE = `  drive screen                   What the window shows. With --in "Group", all of that group
  drive map                      Semantic Markdown UI map of the running app
  drive find "text"              What has this text anywhere on the screen, also outside of the window
  drive goto "Name"              Scroll to an element at once, and flash it
  drive flash "Name"             Point out an element
  drive style "Name" color=danger  Change how an element looks: color, size, gap or direction, or none
  drive press|type|submit|choose|draw|do|state|outline   As above, but the person sees it happen
  drive wait 500                 Milliseconds
  drive shot file.png|jpg        A picture of the window (macOS)
              --in "Group"  --nth 2  --pace 30 (milliseconds between characters or points, 0 for at once)
  drive                          Without a command: does each line of the input as soon as it arrives`;

export interface DriveOptions {
  in?: string;
  nth?: number;
  pace?: number;
}

/** An update replaces the process that listens. */
const RECONNECT_MS = 5_000;
const RETRY_MS = 50;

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
    const end = performance.now() + RECONNECT_MS;
    for (;;) {
      const socket = createConnection(drivePath(project.config.id));
      const { promise, resolve } = Promise.withResolvers<boolean>();
      socket.once("connect", () => resolve(true));
      socket.once("error", () => resolve(false));
      if (await promise) return new Connection(socket);
      if (performance.now() > end) throw new Error(`${project.config.name} isn't open to agents. Open it with: doomed start`);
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

export async function drive(project: Project, args: string[], options: DriveOptions): Promise<boolean> {
  let connection = await Connection.open(project);
  const perform = async (words: string[], options: DriveOptions): Promise<boolean> => {
    if (!connection.isOpen) connection = await Connection.open(project);
    const [command = "", ...rest] = words;
    const { in: within, nth, pace } = options;
    const reply = await connection.send({ command, args: rest, within, nth, pace, ...(command === "draw" && rest[1] !== undefined && { lines: linesOf(rest[1]) }) });
    if (reply.picture) await savePicture(reply.picture, rest[0]);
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

async function savePicture({ shapes, page, size }: NonNullable<DriveReply["picture"]>, file = "screen.png"): Promise<void> {
  if (process.platform !== "darwin") throw new Error("shot only works on macOS. Use screen instead");
  const { shapesToImage } = await import("../../src/window/macos-draw");
  const viewport = new Viewport(() => {});
  viewport.draw(shapes, page, size.height);
  const format = /\.jpe?g$/i.test(file) ? "jpeg" : "png";
  await Bun.write(file, shapesToImage(viewport.shapes(size.height), size, page.background!, format));
  console.log(file);
}

/** Splits a line as a shell does. */
export function parseLine(line: string): { words: string[]; options: DriveOptions } {
  const words: string[] = [];
  const options: Record<string, string> = {};
  let option: string | undefined;
  if (line.trim().startsWith("#")) return { words, options };
  for (const [, double, single, plain] of line.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g)) {
    const word = double !== undefined ? double.replace(/\\(["\\])/g, "$1") : (single ?? plain!);
    if (option !== undefined) {
      options[option] = word;
      option = undefined;
    } else if (plain?.startsWith("--")) option = plain.slice(2);
    else words.push(word);
  }
  const numberOf = (text: string | undefined) => (text === undefined ? undefined : Number(text));
  return { words, options: { in: options.in, nth: numberOf(options.nth), pace: numberOf(options.pace) } };
}
