// Opens the newest version of the whole app. The installed executable never changes, so when it opens and an update
// brought a newer one, its process continues as that one. To macOS and to the person, it's still the same app.
import { createPublicKey, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import { sha256, verifyRelease, type Release, type SignedPayload } from "./release";
import { replaceProcess } from "./replace-process";
import { UpdateStore } from "./update-store";
import type { UpdateOptions } from "./updater";

/** Set for an update's executable: the path of the installed one. */
const INSTALLED = "DOOMED_INSTALLED";

export interface Launch {
  store: UpdateStore;
  publicKey?: KeyObject;
  /** This version has not proved yet that it can open the window and run the app. */
  onTrial: boolean;
  /** The version works, so the next launches rely on it. */
  pass(): void;
  /** The version doesn't work, so the process continues as the one before it. */
  goBack(): never;
}

/** Returns only in the process whose window should open. */
export function launch(app: string, version: number, updates: UpdateOptions | undefined): Launch {
  const store = new UpdateStore(app);
  const publicKey = updates && createPublicKey(updates.publicKey);
  const installed = process.env[INSTALLED];
  // Otherwise programs that the app starts would inherit it.
  delete process.env[INSTALLED];

  if (installed === undefined && publicKey) openNewest(store, app, version, publicKey);

  return {
    store,
    publicKey,
    onTrial: installed !== undefined && store.get().opening === version,
    pass() {
      const { next, release } = store.get();
      const passed = [next, release].find((signed) => signed && versionOf(signed) === version);
      store.save({ window: passed, release: passed, opening: undefined, ...(passed === next && { next: undefined }) });
    },
    goBack() {
      reject(store, version);
      replaceProcess(installed!, {});
      process.exit(1);
    },
  };
}

function openNewest(store: UpdateStore, app: string, version: number, publicKey: KeyObject): void {
  // Windows can't replace a process.
  if (process.platform === "win32") return;
  const { opening } = store.get();
  // It took the whole process down before it could prove itself.
  if (opening !== undefined) reject(store, opening);

  const { next, release, window, badWindow = 0 } = store.get();
  const untried = [next, release].filter((signed) => signed && versionOf(signed) > badWindow);
  for (const signed of [...untried, window]) {
    const found = usable(store, signed, app, publicKey, version);
    if (!found) continue;
    // If nothing gets to change this, the version took the app down, and it won't be opened again.
    if (!window || found.version !== versionOf(window)) store.save({ opening: found.version });
    try {
      replaceProcess(store.program(found), { [INSTALLED]: process.execPath });
    } catch (error) {
      console.error(`Could not open version ${found.version}.`, error);
      reject(store, found.version);
    }
  }
}

function reject(store: UpdateStore, version: number): void {
  const { next, refused = 0 } = store.get();
  const wasNext = next !== undefined && versionOf(next) === version;
  store.save({ opening: undefined, badWindow: version, ...(wasNext && { next: undefined, refused: Math.max(refused, version) }) });
}

const versionOf = ({ payload }: SignedPayload): number => (JSON.parse(payload) as Release).version;

/** What a saved release says, if it is newer than this version and its executable is intact. */
export function usable(
  store: UpdateStore,
  signed: SignedPayload | undefined,
  app: string,
  publicKey: KeyObject | undefined,
  newerThan: number,
): Release | undefined {
  if (!signed || !publicKey) return undefined;
  try {
    const release = verifyRelease(signed, app, publicKey);
    if (release.version <= newerThan) return undefined;
    if (sha256(readFileSync(store.executable(release.version))) !== release.sha256) throw new Error("Its executable was changed");
    return release;
  } catch (error) {
    console.error("Ignored a saved update.", error);
    return undefined;
  }
}
