// Where agents on the same computer reach the running app. Only the person who runs the app can open it.
import { chmodSync, mkdirSync, rmSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { dirname, join } from "node:path";
import { dataDirectory } from "@doomed/protocol/data-directory";
import type { Drive, DriveCommand } from "./inspect/drive";

/** Windows only has pipes, which have names of their own. */
export const drivePath = (app: string): string => (process.platform === "win32" ? `\\\\.\\pipe\\${app}.drive` : join(dataDirectory(app), "drive.sock"));

/** Each line is a command, and so is each answer. An agent can send many without waiting. Returns what stops it. */
export function listenForAgents(app: string, drive: Pick<Drive, "run">): () => void {
  const path = drivePath(app);
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    let rest = "";
    let queue = Promise.resolve();
    socket.setEncoding("utf8");
    socket.on("data", (text: string) => {
      const lines = (rest + text).split("\n");
      rest = lines.pop()!;
      for (const line of lines) {
        queue = queue.then(async () => {
          // Nobody waits for the rest of the commands.
          if (!sockets.has(socket)) return;
          const reply = await drive.run(JSON.parse(line) as DriveCommand);
          if (sockets.has(socket)) socket.write(`${JSON.stringify(reply)}\n`);
        });
      }
    });
    socket.on("error", () => {});
    socket.on("close", () => sockets.delete(socket));
  });
  server.on("error", (error) => console.error("Agents can't use this app.", error));
  if (process.platform !== "win32") {
    mkdirSync(dirname(path), { recursive: true });
    // From an app that crashed.
    rmSync(path, { force: true });
  }
  server.listen(path, () => process.platform !== "win32" && chmodSync(path, 0o600));
  return () => {
    for (const socket of sockets) socket.destroy();
    sockets.clear();
    server.close();
  };
}
