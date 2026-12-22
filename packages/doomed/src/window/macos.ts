import { CString, toArrayBuffer, type Pointer } from "bun:ffi";
import { changedAreas } from "./changes";
import { drawShapes, nsColor } from "./macos-draw";
import { defineClass, getClass, message, nsString, selector, type ObjectPointer, withAutoreleasePool } from "./objc";
import type { Area, AppWindow, InputEvent, Shape, Size, WindowOptions } from ".";

const get = message({ args: ["ptr", "ptr"], returns: "ptr" });
const getObject = message({ args: ["ptr", "ptr", "ptr"], returns: "ptr" });
const getInteger = message({ args: ["ptr", "ptr"], returns: "i64" });
const getNumber = message({ args: ["ptr", "ptr"], returns: "f64" });
const getBool = message({ args: ["ptr", "ptr"], returns: "bool" });
const copyValue = message({ args: ["ptr", "ptr", "ptr", "u64"], returns: "void" });
const getEvent = message({ args: ["ptr", "ptr", "u64", "ptr", "ptr", "bool"], returns: "ptr" });
const initMenuItem = message({ args: ["ptr", "ptr", "ptr", "ptr", "ptr"], returns: "ptr" });
const mouseEvent = message({
  args: ["ptr", "ptr", "u64", "f64", "f64", "u64", "f64", "i64", "ptr", "i64", "i64", "f32"],
  returns: "ptr",
});
const keyEvent = message({
  args: ["ptr", "ptr", "u64", "f64", "f64", "u64", "f64", "i64", "ptr", "ptr", "ptr", "bool", "u16"],
  returns: "ptr",
});
const postEvent = message({ args: ["ptr", "ptr", "ptr", "bool"], returns: "void" });
const setString = message({ args: ["ptr", "ptr", "ptr", "ptr"], returns: "bool" });
const run = message({ args: ["ptr", "ptr"], returns: "void" });
const getPair = message({ args: ["ptr", "ptr", "ptr", "ptr"], returns: "void" });
const setObject = message({ args: ["ptr", "ptr", "ptr"], returns: "void" });
const setBool = message({ args: ["ptr", "ptr", "bool"], returns: "void" });
const setInteger = message({ args: ["ptr", "ptr", "i64"], returns: "void" });
/** An NSRect goes in the same registers as four numbers, but only on Apple silicon. */
const setRect = message({ args: ["ptr", "ptr", "f64", "f64", "f64", "f64"], returns: "void" });
const setPair = message({ args: ["ptr", "ptr", "f64", "f64"], returns: "void" });

// Values from the AppKit headers.
const ACTIVATION_POLICY_REGULAR = 0;
const ACTIVATION_POLICY_PROHIBITED = 2;
const STYLE_BORDERLESS = 0;
const STYLE_TITLED_CLOSABLE_MINIATURIZABLE_RESIZABLE = 1 | 2 | 4 | 8;
const EVENT_MASK_ANY = 0xffff_ffff_ffff_ffffn;
const TERMINATE_CANCEL = 0;
const EVENT = { mouseDown: 1, mouseUp: 2, mouseDragged: 6, keyDown: 10, scrollWheel: 22 };
const MODIFIER = { shift: 1 << 17, control: 1 << 18, option: 1 << 19, command: 1 << 20 };
const PASTEBOARD_TEXT = "public.utf8-plain-text";

/** The characters that AppKit gives for keys that don't type anything. */
const KEYS: Record<string, string> = {
  "\r": "Enter",
  "\u0003": "Enter",
  "\t": "Tab",
  "\u0019": "Tab",
  "\u001b": "Escape",
  "\u007f": "Backspace",
  "\uf728": "Delete",
  "\uf700": "ArrowUp",
  "\uf701": "ArrowDown",
  "\uf702": "ArrowLeft",
  "\uf703": "ArrowRight",
  "\uf729": "Home",
  "\uf72b": "End",
};
/** Keys that the app gets together with Cmd. The menu gets the others. */
const COMMAND_KEYS = new Set(["a", "c", "x", "Backspace", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);
/** How far one step of a mouse wheel moves the content. */
const WHEEL_STEP = 16;

/** How often the window looks for clicks and keys. While someone uses it, that is twice for each picture of a 120 Hz display. */
const CHECK_MS = { inUse: 1000 / 240, idle: 1000 / 60 };
/** How long after the last event or change it counts as in use. */
const IN_USE_MS = 1_000;

/**
 * For tests, so that they don't get in the way of whoever uses the Mac. The window is real and other
 * programs can capture it, but it is far outside every display, and macOS never lets the app come to the
 * front or have a Dock icon.
 */
const HIDDEN = process.env.DOOMED_HIDDEN === "1";
const FAR_AWAY = -16_000;

const create = (type: ObjectPointer): ObjectPointer => get(get(type, selector("alloc")), selector("init"))!;

const textOf = (string: ObjectPointer | null): string => (string ? new CString(get(string, selector("UTF8String")) as Pointer).toString() : "");

/** The numbers of a struct such as NSPoint, which can't be returned the same way on Intel and Apple silicon. */
function structOf(object: ObjectPointer, property: string, count: number): number[] {
  const numbers = new Float64Array(count);
  copyValue(getObject(object, selector("valueForKey:"), nsString(property)), selector("getValue:size:"), numbers, BigInt(numbers.byteLength));
  return [...numbers];
}

/** What macOS wants drawn: what changed, and what it lost itself. It ignores whatever is drawn outside this. */
function areasBeingDrawn(view: ObjectPointer): Area[] {
  const list = new BigUint64Array(1);
  const count = new BigInt64Array(1);
  getPair(view, selector("getRectsBeingDrawn:count:"), list, count);
  if (count[0] === 0n) return [];
  const numbers = new Float64Array(toArrayBuffer(Number(list[0]) as Pointer, 0, Number(count[0]) * 32));
  return Array.from({ length: Number(count[0]) }, (_, index) => {
    const [x, y, width, height] = numbers.subarray(index * 4) as unknown as [number, number, number, number];
    return { x, y, width, height };
  });
}

/** Adds the application menu, which is what makes Cmd-Q work. */
function addQuitMenu(app: ObjectPointer, title: string): void {
  const quit = initMenuItem(
    get(getClass("NSMenuItem"), selector("alloc")),
    selector("initWithTitle:action:keyEquivalent:"),
    nsString(`Quit ${title}`),
    selector("terminate:"),
    nsString("q"),
  );
  const appMenu = create(getClass("NSMenu"));
  const appMenuItem = create(getClass("NSMenuItem"));
  const menuBar = create(getClass("NSMenu"));
  setObject(appMenu, selector("addItem:"), quit);
  setObject(appMenuItem, selector("setSubmenu:"), appMenu);
  setObject(menuBar, selector("addItem:"), appMenuItem);
  setObject(app, selector("setMainMenu:"), menuBar);
}

/** Opens the window. */
export function openWindow(options: WindowOptions, onEvent: (event: InputEvent) => void): AppWindow {
  let open = true;
  let shapes: Shape[] = [];
  let lastUse = performance.now();

  const delegateClass = defineClass("DoomedDelegate", "NSObject", {
    "windowWillClose:": {
      returns: "void",
      call: () => {
        open = false;
      },
    },
    "windowDidResize:": {
      returns: "void",
      call: () => onEvent({ type: "resize", ...size() }),
    },
    // Cancels macOS's own exit, so that `run` returns and the program ends normally.
    "applicationShouldTerminate:": {
      returns: "u64",
      call: () => {
        open = false;
        return TERMINATE_CANCEL;
      },
    },
  });

  // AppKit measures from the bottom left unless a view says it is flipped.
  const contentViewClass = defineClass("DoomedContentView", "NSView", {
    isFlipped: { returns: "bool", call: () => true },
    "drawRect:": { returns: "void", call: () => shapes.length > 0 && drawShapes(shapes, areasBeingDrawn(contentView)) },
  });

  const { app, window, contentView } = withAutoreleasePool(() => {
    const app = get(getClass("NSApplication"), selector("sharedApplication"))!;
    const delegate = create(delegateClass);
    setInteger(app, selector("setActivationPolicy:"), HIDDEN ? ACTIVATION_POLICY_PROHIBITED : ACTIVATION_POLICY_REGULAR);
    setObject(app, selector("setDelegate:"), delegate);
    addQuitMenu(app, options.title);
    run(app, selector("finishLaunching"));

    const window = create(getClass("NSWindow"));
    const contentView = create(contentViewClass);
    setBool(window, selector("setReleasedWhenClosed:"), false);
    // macOS moves a window with a title bar back onto the display.
    setInteger(window, selector("setStyleMask:"), HIDDEN ? STYLE_BORDERLESS : STYLE_TITLED_CLOSABLE_MINIATURIZABLE_RESIZABLE);
    setObject(window, selector("setTitle:"), nsString(options.title));
    setObject(window, selector("setBackgroundColor:"), nsColor(options.background));
    setObject(window, selector("setContentView:"), contentView);
    setPair(window, selector("setContentSize:"), options.width, options.height);
    if (HIDDEN) {
      setPair(window, selector("setFrameOrigin:"), FAR_AWAY, FAR_AWAY);
      setObject(window, selector("orderBack:"), null);
    } else {
      run(window, selector("center"));
      setObject(window, selector("makeKeyAndOrderFront:"), null);
      setBool(app, selector("activateIgnoringOtherApps:"), true);
    }
    // Not before this, because setting the size and showing the window can both resize it.
    setObject(window, selector("setDelegate:"), delegate);

    return { app, window, contentView };
  });

  function size(): Size {
    const [, , width, height] = withAutoreleasePool(() => structOf(contentView, "frame", 4)) as [number, number, number, number];
    return { width, height };
  }

  /** Tells the app about a click, a key or scrolling. Returns whether macOS should not handle it too. */
  function handle(event: ObjectPointer): boolean {
    const type = Number(getInteger(event, selector("type")));
    const flags = Number(getInteger(event, selector("modifierFlags")));
    const has = (modifier: number) => (flags & modifier) !== 0;
    if (type === EVENT.keyDown) {
      const text = textOf(get(event, selector("characters")));
      const key = KEYS[text] ?? (has(MODIFIER.command) ? textOf(get(event, selector("charactersIgnoringModifiers"))).toLowerCase() : text);
      if (has(MODIFIER.command) && key === "v") {
        const pasteboard = get(getClass("NSPasteboard"), selector("generalPasteboard"))!;
        onEvent({ type: "paste", text: textOf(getObject(pasteboard, selector("stringForType:"), nsString(PASTEBOARD_TEXT))) });
        return true;
      }
      if (has(MODIFIER.command) && !COMMAND_KEYS.has(key)) return false;
      // Control characters, and the keys that AppKit gives private characters, don't type anything.
      const types = !KEYS[text] && !has(MODIFIER.command) && !has(MODIFIER.control) && !/[\u0000-\u001f\uf700-\uf8ff]/.test(text);
      onEvent({ type: "key", key, text: types ? text : "", shift: has(MODIFIER.shift), option: has(MODIFIER.option), command: has(MODIFIER.command) });
      // AppKit beeps for a key that no native control takes.
      return true;
    }
    if (type === EVENT.scrollWheel) {
      const by = getNumber(event, selector("scrollingDeltaY"));
      if (by !== 0) onEvent({ type: "scroll", by: -by * (getBool(event, selector("hasPreciseScrollingDeltas")) ? 1 : WHEEL_STEP) });
      return false;
    }
    if (type !== EVENT.mouseDown && type !== EVENT.mouseUp && type !== EVENT.mouseDragged) return false;
    const [x, fromBottom] = structOf(event, "locationInWindow", 2) as [number, number];
    const y = size().height - fromBottom;
    if (type === EVENT.mouseUp) onEvent({ type: "up", x, y });
    else if (type === EVENT.mouseDragged) onEvent({ type: "move", x, y });
    // The title bar is above 0.
    else if (y >= 0) onEvent({ type: "down", x, y, clicks: Number(getInteger(event, selector("clickCount"))), shift: has(MODIFIER.shift) });
    return false;
  }

  function handlePendingEvents(): void {
    withAutoreleasePool(() => {
      const mode = nsString("kCFRunLoopDefaultMode");
      const next = selector("nextEventMatchingMask:untilDate:inMode:dequeue:");
      // Without a date this does not wait: it returns null when nothing is pending.
      let event: ObjectPointer | null;
      while ((event = getEvent(app, next, EVENT_MASK_ANY, null, mode, true))) {
        lastUse = performance.now();
        if (!handle(event)) setObject(app, selector("sendEvent:"), event);
      }
    });
  }

  return {
    draw(changed) {
      const areas = changedAreas(shapes, changed, size());
      shapes = changed;
      if (areas.length === 0) return;
      lastUse = performance.now();
      withAutoreleasePool(() => {
        if (process.arch === "arm64") {
          for (const { x, y, width, height } of areas) {
            setRect(contentView, selector("setNeedsDisplayInRect:"), x, y, width, height);
            // One by one, because macOS otherwise draws the whole area around all of them.
            run(contentView, selector("displayIfNeeded"));
          }
        } else {
          setBool(contentView, selector("setNeedsDisplay:"), true);
          run(contentView, selector("displayIfNeeded"));
        }
        // Otherwise macOS only gets the new picture when the window looks for events again.
        run(getClass("CATransaction"), selector("flush"));
      });
    },

    size,

    copy(text) {
      withAutoreleasePool(() => {
        const pasteboard = get(getClass("NSPasteboard"), selector("generalPasteboard"))!;
        getInteger(pasteboard, selector("clearContents"));
        setString(pasteboard, selector("setString:forType:"), nsString(text), nsString(PASTEBOARD_TEXT));
      });
    },

    post(event) {
      withAutoreleasePool(() => {
        const number = getInteger(window, selector("windowNumber"));
        const type = getClass("NSEvent");
        const post = (made: ObjectPointer | null) => postEvent(app, selector("postEvent:atStart:"), made, false);
        if (event.type === "down" || event.type === "move" || event.type === "up") {
          const kind = { down: EVENT.mouseDown, move: EVENT.mouseDragged, up: EVENT.mouseUp }[event.type];
          const create = selector("mouseEventWithType:location:modifierFlags:timestamp:windowNumber:context:eventNumber:clickCount:pressure:");
          const flags = event.type === "down" && event.shift ? MODIFIER.shift : 0;
          const clicks = event.type === "down" ? event.clicks : 1;
          post(mouseEvent(type, create, kind, event.x, size().height - event.y, flags, 0, number, null, 0, clicks, 1));
        } else if (event.type === "key") {
          const create = selector("keyEventWithType:location:modifierFlags:timestamp:windowNumber:context:characters:charactersIgnoringModifiers:isARepeat:keyCode:");
          const flags = (["shift", "option", "command"] as const).reduce((all, name) => all | (event[name] ? MODIFIER[name] : 0), 0);
          const text = nsString(Object.keys(KEYS).find((character) => KEYS[character] === event.key) ?? event.key);
          post(keyEvent(type, create, EVENT.keyDown, 0, 0, flags, 0, number, null, text, text, false, 0));
        } else if (event.type === "resize") {
          setPair(window, selector("setContentSize:"), event.width, event.height);
        } else onEvent(event);
      });
    },

    setTitle(title) {
      withAutoreleasePool(() => setObject(window, selector("setTitle:"), nsString(title)));
    },

    async run() {
      while (open) {
        handlePendingEvents();
        await Bun.sleep(performance.now() - lastUse < IN_USE_MS ? CHECK_MS.inUse : CHECK_MS.idle);
      }
    },
  };
}
