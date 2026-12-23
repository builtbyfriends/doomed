// Live multiplayer sync + WebSocket cursor server for Board.
import { createSyncServer, sqliteSyncBackend } from "doomed/server";
import { boardSync } from "./src/sync";

const syncServer = createSyncServer(boardSync, {
  backend: sqliteSyncBackend("dist/board-server.db"),
});

const server = Bun.serve({
  port: 4100,
  hostname: "localhost",
  fetch: (req, srv) => syncServer.fetch(req, srv),
  websocket: syncServer.websocket,
});

console.log(`Board sync + live cursors server running at ${server.url}`);
