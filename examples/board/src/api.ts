import { createSyncServer, memorySyncBackend } from "doomed/server";
import { boardSync } from "./sync";

export function createServer() {
  return createSyncServer(boardSync, { backend: memorySyncBackend() });
}
