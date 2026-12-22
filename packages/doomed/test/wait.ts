/** An update that comes right after a launch only applies when that launch passed its trial of 5 seconds. */
const TIMEOUT_MS = 10_000;

export async function waitFor<T>(what: string, check: () => T | undefined | Promise<T | undefined>): Promise<T> {
  const deadline = Date.now() + TIMEOUT_MS;
  while (Date.now() < deadline) {
    const result = await check();
    if (result !== undefined) return result;
    await Bun.sleep(5);
  }
  throw new Error(`Timed out waiting for ${what}`);
}
