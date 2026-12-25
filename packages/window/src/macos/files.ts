// Files that a person gives to the app: with the file dialog, or by dropping them on the window.
import { statSync } from "node:fs";
import { basename } from "node:path";
import { CString, dlopen, FFIType, JSCallback, ptr, type Pointer } from "bun:ffi";
import { cstring, getClass, message, nsString, selector, type Method, type ObjectPointer, withAutoreleasePool } from "../objc";
import type { ChosenFile, FileChoice } from "..";

const get = message({ args: ["ptr", "ptr"], returns: "ptr" });
const getObject = message({ args: ["ptr", "ptr", "ptr"], returns: "ptr" });
const getAt = message({ args: ["ptr", "ptr", "u64"], returns: "ptr" });
const getCount = message({ args: ["ptr", "ptr"], returns: "u64" });
const setBool = message({ args: ["ptr", "ptr", "bool"], returns: "void" });
const setObject = message({ args: ["ptr", "ptr", "ptr"], returns: "void" });
const showSheet = message({ args: ["ptr", "ptr", "ptr", "ptr"], returns: "void" });

// Values from the AppKit headers.
const RESPONSE_OK = 1;
const DRAG = { none: 0, copy: 1 };
const FILE_URL = "public.file-url";
/** The types of macOS for `image/*` and the like. */
const TYPES: Record<string, string> = { image: "public.image", audio: "public.audio", video: "public.movie", text: "public.text" };

const textOf = (string: ObjectPointer | null): string => (string ? new CString(get(string, selector("UTF8String")) as Pointer).toString() : "");

function* each(array: ObjectPointer | null): Generator<ObjectPointer> {
  const count = array ? Number(getCount(array, selector("count"))) : 0;
  for (let i = 0; i < count; i++) yield getAt(array!, selector("objectAtIndex:"), BigInt(i))!;
}

/** What the app gets of the files at these paths. It leaves out folders, and files that can't be read. */
export function describeFiles(paths: readonly string[]): ChosenFile[] {
  return paths.flatMap((path) => {
    try {
      const found = statSync(path);
      return found.isFile() ? [{ name: basename(path), size: found.size, type: Bun.file(path).type.split(";")[0]! }] : [];
    } catch {
      return [];
    }
  });
}

/** The types that the dialog offers, or none if one of the rules has no type in macOS. Then it offers all files. */
export function dialogTypes(accept: readonly string[]): string[] {
  const types = accept.map((rule) => {
    if (rule.startsWith(".")) return rule.slice(1);
    const [kind, sort] = rule.split("/");
    return sort === "*" ? TYPES[kind!] : undefined;
  });
  return types.every((type) => type) ? (types as string[]) : [];
}

/** The parts of a block without variables, which macOS calls when the dialog closes. It has to stay in memory. */
let block: { bytes: BigUint64Array; parts: unknown[] } | undefined;
let whenClosed: (response: number) => void = () => {};

function closedBlock(): Pointer {
  if (!block) {
    const { symbols: system } = dlopen("/usr/lib/libSystem.B.dylib", { dlsym: { args: [FFIType.i64, FFIType.ptr], returns: FFIType.ptr } });
    // -2 searches everything that is loaded.
    const isa = system.dlsym(-2, cstring("_NSConcreteGlobalBlock"));
    if (!isa) throw new Error("macOS has no _NSConcreteGlobalBlock");
    const invoke = new JSCallback((_block: Pointer, response: number | bigint) => whenClosed(Number(response)), { args: ["ptr", "i64"], returns: "void" });
    const signature = cstring("v24@?0q8");
    const descriptor = new BigUint64Array([0n, 32n, BigInt(ptr(signature))]);
    // Global, so nothing copies or frees it, and with a signature.
    const flags = BigInt((1 << 28) | (1 << 30));
    const bytes = new BigUint64Array([BigInt(isa), flags, BigInt(invoke.ptr!), BigInt(ptr(descriptor))]);
    block = { bytes, parts: [invoke, signature, descriptor] };
  }
  return ptr(block.bytes);
}

/** Shows the file dialog on the window. `done` gets no files if someone cancels it. */
export function showFileDialog(window: ObjectPointer, { accept = [], multiple = false }: FileChoice, done: (files: ChosenFile[]) => void): void {
  withAutoreleasePool(() => {
    const panel = get(get(getClass("NSOpenPanel"), selector("openPanel"))!, selector("retain"))!;
    setBool(panel, selector("setCanChooseFiles:"), true);
    setBool(panel, selector("setCanChooseDirectories:"), false);
    setBool(panel, selector("setAllowsMultipleSelection:"), multiple);
    const types = dialogTypes(accept);
    if (types.length > 0) {
      const array = get(getClass("NSMutableArray"), selector("array"))!;
      for (const type of types) setObject(array, selector("addObject:"), nsString(type));
      setObject(panel, selector("setAllowedFileTypes:"), array);
    }
    whenClosed = (response) => {
      const paths = withAutoreleasePool(() =>
        response === RESPONSE_OK ? [...each(get(panel, selector("URLs")))].map((url) => textOf(get(url, selector("path")))) : [],
      );
      get(panel, selector("autorelease"));
      done(describeFiles(paths));
    };
    showSheet(panel, selector("beginSheetModalForWindow:completionHandler:"), window, closedBlock());
  });
}

export interface DropHandlers {
  /** Files are over the window. Returns whether what is there takes them. */
  over(drag: ObjectPointer): boolean;
  left(): void;
  drop(drag: ObjectPointer): boolean;
}

const views = new Map<string, DropHandlers>();
const handlersOf = (view?: ObjectPointer) => (view ? views.get(String(view)) : undefined);
const over = (view?: ObjectPointer, drag?: ObjectPointer) => (drag && handlersOf(view)?.over(drag) ? DRAG.copy : DRAG.none);

/** What a view needs so that files can be dropped on it. */
export const DROP_METHODS: Record<string, Method> = {
  "draggingEntered:": { returns: "u64", call: over },
  "draggingUpdated:": { returns: "u64", call: over },
  "draggingExited:": { returns: "void", call: (view) => handlersOf(view)?.left() },
  "performDragOperation:": { returns: "bool", call: (view, drag) => Boolean(drag && handlersOf(view)?.drop(drag)) },
};

export function takeDrops(view: ObjectPointer, handlers: DropHandlers): () => void {
  views.set(String(view), handlers);
  withAutoreleasePool(() => setObject(view, selector("registerForDraggedTypes:"), getObject(getClass("NSArray"), selector("arrayWithObject:"), nsString(FILE_URL))));
  return () => void views.delete(String(view));
}

export function droppedFiles(drag: ObjectPointer): ChosenFile[] {
  return withAutoreleasePool(() => {
    const items = get(get(drag, selector("draggingPasteboard"))!, selector("pasteboardItems"));
    const paths = [...each(items)].flatMap((item) => {
      const text = getObject(item, selector("stringForType:"), nsString(FILE_URL));
      const url = text && getObject(getClass("NSURL"), selector("URLWithString:"), text);
      // Finder gives a number instead of a path. This finds the path.
      const file = url && get(url, selector("filePathURL"));
      return file ? [textOf(get(file, selector("path")))] : [];
    });
    return describeFiles(paths);
  });
}
