import { dlopen, ptr } from "bun:ffi";

/**
 * Makes this process run another executable from its start, with the same process id. Files, windows and threads are
 * gone. Returns only by throwing.
 */
export function replaceProcess(path: string, environment: Record<string, string>): never {
  const { symbols } = dlopen(process.platform === "darwin" ? "/usr/lib/libSystem.B.dylib" : "libc.so.6", {
    execve: { args: ["ptr", "ptr", "ptr"], returns: "i32" },
  });
  // These have to stay alive until the call, because the lists only have their addresses.
  const strings: Buffer[] = [];
  const cstring = (text: string) => {
    const bytes = Buffer.from(`${text}\0`);
    strings.push(bytes);
    return BigInt(ptr(bytes));
  };
  const listOf = (texts: string[]) => new BigUint64Array([...texts.map(cstring), 0n]);
  const variables = Object.entries({ ...process.env, ...environment }).map(([name, value]) => `${name}=${value}`);
  symbols.execve(Buffer.from(`${path}\0`), listOf([path]), listOf(variables));
  throw new Error(`Could not run ${path}`);
}
