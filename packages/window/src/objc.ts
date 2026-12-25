// A small bridge to the Objective-C runtime, which is how macOS frameworks
// can be called without native code of our own.
import { dlopen, JSCallback, type FFIFunction, type Pointer } from "bun:ffi";

/** Short strings and some numbers are stored in the pointer itself, which makes it too large for a number. */
export type ObjectPointer = Pointer | bigint;

const LIBOBJC = "/usr/lib/libobjc.A.dylib";

/** Importing this module must work on Linux and Windows too, because code that every app loads reaches it. Only a call fails there. */
const unavailable = (): never => {
  throw new Error("The Objective-C runtime is only available on macOS");
};

const RUNTIME = {
  objc_getClass: { args: ["ptr"], returns: "ptr" },
  sel_registerName: { args: ["ptr"], returns: "ptr" },
  objc_allocateClassPair: { args: ["ptr", "ptr", "u64"], returns: "ptr" },
  objc_registerClassPair: { args: ["ptr"], returns: "void" },
  class_addMethod: { args: ["ptr", "ptr", "ptr", "ptr"], returns: "bool" },
  objc_autoreleasePoolPush: { args: [], returns: "ptr" },
  objc_autoreleasePoolPop: { args: ["ptr"], returns: "void" },
} as const;

const runtime: ReturnType<typeof dlopen<typeof RUNTIME>>["symbols"] =
  process.platform === "darwin" ? dlopen(LIBOBJC, RUNTIME).symbols : new Proxy({} as any, { get: () => unavailable });

export const cstring = (text: string) => Buffer.from(`${text}\0`);

/** Loads a system framework, so that its classes can be found by name. */
export function loadFramework(name: string, anyFunction: string): void {
  dlopen(`/System/Library/Frameworks/${name}.framework/${name}`, {
    [anyFunction]: { args: [], returns: "void" },
  });
}

const classes = new Map<string, ObjectPointer>();

export function getClass(name: string): ObjectPointer {
  let found = classes.get(name);
  if (!found) {
    found = runtime.objc_getClass(cstring(name)) ?? undefined;
    if (!found) throw new Error(`Objective-C class not found: ${name}`);
    classes.set(name, found);
  }
  return found;
}

const selectors = new Map<string, ObjectPointer>();

export function selector(name: string): ObjectPointer {
  let found = selectors.get(name);
  if (!found) {
    found = runtime.sel_registerName(cstring(name))!;
    selectors.set(name, found);
  }
  return found;
}

const msgCache = new Map<string, any>();

/**
 * `objc_msgSend` must be called with the exact signature of the method, so
 * each unique signature gets one cached binding.
 *
 * An NSSize or NSPoint is passed as two f64 arguments. Larger structs, such
 * as NSRect, are passed differently on Intel and Apple silicon: avoid them.
 */
export function message<const F extends FFIFunction>(signature: F) {
  const key = `${(signature.args ?? []).join(",")}->${signature.returns ?? "void"}`;
  let fn = msgCache.get(key);
  if (!fn) {
    fn = process.platform === "darwin" ? dlopen(LIBOBJC, { objc_msgSend: signature }).symbols.objc_msgSend : unavailable;
    msgCache.set(key, fn);
  }
  return fn as ReturnType<typeof dlopen<{ objc_msgSend: F }>>["symbols"]["objc_msgSend"];
}

/** Releases the temporary objects that macOS creates while `body` runs. */
export function withAutoreleasePool<T>(body: () => T): T {
  const pool = runtime.objc_autoreleasePoolPush();
  try {
    return body();
  } finally {
    runtime.objc_autoreleasePoolPop(pool);
  }
}

const getObject = message({ args: ["ptr", "ptr", "ptr"], returns: "ptr" });

/** The current autorelease pool releases it. */
export const nsString = (text: string): ObjectPointer => getObject(getClass("NSString"), selector("stringWithUTF8String:"), cstring(text))!;

const retain = message({ args: ["ptr", "ptr"], returns: "ptr" });

/** Keeps what `make` returns, because an app uses few fonts and colors, again and again. */
export function kept<Key extends string | number>(make: (key: Key) => ObjectPointer): (key: Key) => ObjectPointer {
  const all = new Map<Key, ObjectPointer>();
  return (key) => {
    let found = all.get(key);
    if (!found) all.set(key, (found = withAutoreleasePool(() => retain(make(key), selector("retain"))!)));
    return found;
  };
}

export interface Method {
  returns: "void" | "bool" | "u64" | "ptr";
  /** Gets the object, and the first argument of a method that has one. */
  call: (self?: ObjectPointer, first?: ObjectPointer) => ObjectPointer | number | boolean | null | void;
}

// The type codes that Objective-C uses to describe a method.
const TYPE_CODES = { void: "v", bool: "B", u64: "Q", ptr: "@" };

// The runtime calls these for as long as the program runs, so keep them alive.
const callbacks: JSCallback[] = [];

/** Defines a class whose methods are JavaScript functions. Receives `self` as its first argument. */
export function defineClass(name: string, superclass: string, methods: Record<string, Method>): ObjectPointer {
  const defined = runtime.objc_allocateClassPair(getClass(superclass), cstring(name), 0);
  if (!defined) throw new Error(`Objective-C class already exists: ${name}`);
  for (const [methodName, { returns, call }] of Object.entries(methods)) {
    const callback = methodName.endsWith(":")
      ? new JSCallback((self: ObjectPointer, _selector: Pointer, first: ObjectPointer) => call(self, first), { args: ["ptr", "ptr", "ptr"], returns })
      : new JSCallback((self: ObjectPointer) => call(self), { args: ["ptr", "ptr"], returns });
    callbacks.push(callback);
    const encoding = `${TYPE_CODES[returns]}@:${methodName.endsWith(":") ? "@" : ""}`;
    runtime.class_addMethod(defined, selector(methodName), callback.ptr, cstring(encoding));
  }
  runtime.objc_registerClassPair(defined);
  return defined;
}
