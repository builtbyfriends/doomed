import { CString, dlopen, type Pointer } from "bun:ffi";
import { macosIsDark } from "./appearance";
import { AccessibilityTree, attachAccessibility, doomedViewClass } from "./macos/a11y";
import { nsColor } from "./macos/draw";
import { droppedFiles, showFileDialog, takeDrops } from "./macos/files";
import { Pictures } from "./macos/picture";
import { openSound } from "./macos/sound";
import { useFonts } from "./macos/text";
import { findSleep, runBriefly, wake, WOKEN, type Sleep } from "./macos/wait";
import { defineClass, getClass, message, nsString, selector, type ObjectPointer, withAutoreleasePool } from "./objc";
import { Pace, refreshOf, type Refreshes } from "./pace";
import { RemoteImages } from "./remote";
import { GESTURE_MS, Scrolling, Swipe, zoomOf } from "./scroll";
import type { ShmHost } from "./shm";
import { SoundPlayers } from "./sounds";
import { throughGlass } from "./glass";
import { Viewport } from "./viewport";
import type { AppWindow, CursorKind, InputEvent, Size, WindowOptions } from ".";

const get = message({ args: ["ptr", "ptr"], returns: "ptr" });
const getObject = message({ args: ["ptr", "ptr", "ptr"], returns: "ptr" });
const getInteger = message({ args: ["ptr", "ptr"], returns: "i64" });
const getNumber = message({ args: ["ptr", "ptr"], returns: "f64" });
const getBool = message({ args: ["ptr", "ptr"], returns: "bool" });
const responds = message({ args: ["ptr", "ptr", "ptr"], returns: "bool" });
const linkTo = message({ args: ["ptr", "ptr", "ptr", "ptr"], returns: "ptr" });
const addTo = message({ args: ["ptr", "ptr", "ptr", "ptr"], returns: "void" });
const setRange = message({ args: ["ptr", "ptr", "f32", "f32", "f32"], returns: "void" });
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
const setObject = message({ args: ["ptr", "ptr", "ptr"], returns: "void" });
const setBool = message({ args: ["ptr", "ptr", "bool"], returns: "void" });
const setInteger = message({ args: ["ptr", "ptr", "i64"], returns: "void" });
const observe = message({ args: ["ptr", "ptr", "ptr", "ptr", "u64", "ptr"], returns: "void" });
const setPair = message({ args: ["ptr", "ptr", "f64", "f64"], returns: "void" });

const { symbols: animation } = dlopen("/System/Library/Frameworks/QuartzCore.framework/QuartzCore", {
  CACurrentMediaTime: { args: [], returns: "f64" },
});

// Values from the AppKit headers.
const ACTIVATION_POLICY_REGULAR = 0;
const STYLE_TITLED_CLOSABLE_MINIATURIZABLE_RESIZABLE = 1 | 2 | 4 | 8;
const MATERIAL_UNDER_WINDOW = 21;
const BLEND_BEHIND_WINDOW = 0;
const RESIZES_WITH_PARENT = 2 | 16;
const EVENT_MASK_ANY = 0xffff_ffff_ffff_ffffn;
const TERMINATE_CANCEL = 0;
const EVENT = { mouseDown: 1, mouseUp: 2, rightMouseDown: 3, mouseMoved: 5, mouseDragged: 6, mouseExited: 9, keyDown: 10, scrollWheel: 22, magnify: 30 };
/** The pointer comes or goes, another app gets the focus, or macOS has news of its own. Nobody does anything in the window then, so it can go on sleeping. */
const NOT_USE = new Set([8, 9, 13, 14]);
const MODIFIER = { shift: 1 << 17, control: 1 << 18, option: 1 << 19, command: 1 << 20 };
const RUN_LOOP_MODE = "kCFRunLoopDefaultMode";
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
  "\uf72c": "PageUp",
  "\uf72d": "PageDown",
  "\uf704": "F1",
  "\uf705": "F2",
  "\uf706": "F3",
  "\uf707": "F4",
  "\uf708": "F5",
  "\uf709": "F6",
  "\uf70a": "F7",
  "\uf70b": "F8",
  "\uf70c": "F9",
  "\uf70d": "F10",
  "\uf70e": "F11",
  "\uf70f": "F12",
};
/** System menu Cmd shortcuts reserved for macOS; all other Cmd+<key> combos flow directly to the app. */
const MENU_KEYS = new Set(["q", "h", "m", "w"]);
/** How far one step of a mouse wheel moves the content. */
const WHEEL_STEP = 16;

/**
 * How often the window looks for clicks and keys if it can't sleep until something happens. While something moves, that
 * is twice for each picture of a 120 Hz display.
 */
const CHECK_MS = { inUse: 1000 / 240, atRest: 1000 / 60 };
/** The longest sleep. Timers don't end it, so at rest they can be this late, such as the one for the next try to reach the update server. */
const SLEEP_MS = 1_000;
/** How long after the last event or change it counts as in use. */
const IN_USE_MS = 1_000;

const create = (type: ObjectPointer): ObjectPointer => get(get(type, selector("alloc")), selector("init"))!;

const textOf = (string: ObjectPointer | null): string => (string ? new CString(get(string, selector("UTF8String")) as Pointer).toString() : "");

/** The numbers of a struct such as NSPoint, which can't be returned the same way on Intel and Apple silicon. */
function structOf(object: ObjectPointer, property: string, count: number): number[] {
  const numbers = new Float64Array(count);
  copyValue(getObject(object, selector("valueForKey:"), nsString(property)), selector("getValue:size:"), numbers, BigInt(numbers.byteLength));
  return [...numbers];
}

const isDark = (rgb: number): boolean => ((rgb >> 16) & 0xff) * 0.299 + ((rgb >> 8) & 0xff) * 0.587 + (rgb & 0xff) * 0.114 < 128;

/** The title bar follows the window's color. Otherwise it can be light above a dark app. */
function setBackground(window: ObjectPointer, color: number): void {
  const appearance = nsString(isDark(color) ? "NSAppearanceNameDarkAqua" : "NSAppearanceNameAqua");
  setObject(window, selector("setBackgroundColor:"), nsColor(color));
  setObject(window, selector("setAppearance:"), getObject(getClass("NSAppearance"), selector("appearanceNamed:"), appearance));
}

/**
 * Blurs what is behind the window, below everything that the app draws. With Reduce Transparency, macOS makes it solid.
 * The window itself stays solid: this view shows what is behind it anyway, and a clear window has a title bar without a background.
 */
function addGlass(window: ObjectPointer, contentView: ObjectPointer): void {
  const glass = create(getClass("NSVisualEffectView"));
  setInteger(glass, selector("setMaterial:"), MATERIAL_UNDER_WINDOW);
  setInteger(glass, selector("setBlendingMode:"), BLEND_BEHIND_WINDOW);
  setInteger(contentView, selector("setAutoresizingMask:"), RESIZES_WITH_PARENT);
  // While both are still empty, so that they get larger by the same.
  setObject(glass, selector("addSubview:"), contentView);
  setObject(window, selector("setContentView:"), glass);
}

/** Adds the application menu (Hide/Minimize/Close/Quit) so Cmd-H/M/W/Q work natively. */
function addQuitMenu(app: ObjectPointer, title: string): void {
  const makeItem = (label: string, action: string, key: string) =>
    initMenuItem(
      get(getClass("NSMenuItem"), selector("alloc")),
      selector("initWithTitle:action:keyEquivalent:"),
      nsString(label),
      selector(action),
      nsString(key),
    );
  const appMenu = create(getClass("NSMenu"));
  setObject(appMenu, selector("addItem:"), makeItem(`Hide ${title}`, "hide:", "h"));
  setObject(appMenu, selector("addItem:"), makeItem("Minimize", "performMiniaturize:", "m"));
  setObject(appMenu, selector("addItem:"), makeItem("Close Window", "performClose:", "w"));
  setObject(appMenu, selector("addItem:"), makeItem(`Quit ${title}`, "terminate:", "q"));
  const appMenuItem = create(getClass("NSMenuItem"));
  const menuBar = create(getClass("NSMenu"));
  setObject(appMenuItem, selector("setSubmenu:"), appMenu);
  setObject(menuBar, selector("addItem:"), appMenuItem);
  setObject(app, selector("setMainMenu:"), menuBar);
}

const CURSOR_SELECTOR: Record<CursorKind, string> = {
  default: "arrowCursor",
  pointer: "pointingHandCursor",
  text: "IBeamCursor",
  crosshair: "crosshairCursor",
  grab: "openHandCursor",
  grabbing: "closedHandCursor",
  "ew-resize": "resizeLeftRightCursor",
  "ns-resize": "resizeUpDownCursor",
  "not-allowed": "operationNotAllowedCursor",
};

function isSafeExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" || parsed.protocol === "mailto:";
  } catch {
    return false;
  }
}

/** Opens the window. */
export function openWindow(options: WindowOptions, onEvent: (event: InputEvent) => void, onFrame?: () => void, shm?: ShmHost): AppWindow {
  let open = true;
  const isGlass = options.glass === true;
  const viewport = new Viewport(onEvent);
  let background = macosIsDark() ? options.background.dark : options.background.light;
  let lastUse = performance.now();
  let refreshes: Refreshes = { at: 0, every: 1000 / 60 };
  let animating = false;
  let trackingPointer = false;
  let pointerInside = false;
  let refreshId = 0;
  let drawnRefresh = -1;
  let retrying = false;
  let framePending = false;
  let lastFrameSent = -Infinity;
  /** The file dialog is open, and gets all clicks and keys. */
  let choosing = false;
  /** What is under the dragged files takes them. */
  let takesFiles = false;
  let filesAt = "";

  /** For what macOS tells the delegate. That can happen during a sleep, and doesn't end it. */
  function used(): void {
    lastUse = performance.now();
    wake();
  }

  const delegateClass = defineClass("DoomedDelegate", "NSObject", {
    "windowWillClose:": {
      returns: "void",
      call: () => {
        open = false;
        wake();
      },
    },
    "windowDidResize:": {
      returns: "void",
      call: () => {
        used();
        current = readSize();
        viewport.resize(current.height);
        a11yTree.dirty();
        viewport.tell({ type: "resize", ...current });
        if (viewport.drawn) pace.request();
      },
    },
    // A display with other pixels, such as when the window moves to another one.
    "windowDidChangeBackingProperties:": {
      returns: "void",
      call: () => {
        used();
        if (viewport.drawn) pace.request();
      },
    },
    "windowDidChangeScreen:": {
      returns: "void",
      call: () => {
        used();
        followDisplay();
      },
    },
    // The app's `effectiveAppearance`, which is the only thing that this observes.
    "observeValueForKeyPath:ofObject:change:context:": {
      returns: "void",
      call: () => {
        used();
        const name = withAutoreleasePool(() => textOf(get(get(app, selector("effectiveAppearance"))!, selector("name"))));
        viewport.tell({ type: "theme", isDark: name.includes("Dark") });
      },
    },
    "refreshed:": {
      returns: "void",
      call: () => {
        const ts = getNumber(link!, selector("timestamp")) * 1000;
        const every = getNumber(link!, selector("duration")) * 1000 || refreshes.every;
        refreshes = { at: ts, every };
        refreshId++;
        let woke = false;
        if (scrolling.moving) {
          lastUse = performance.now();
          if (step(ts)) {
            if (pace.showNow(ts + 0.5)) {
              drawnRefresh = refreshId;
              retrying = false;
            } else {
              retrying = true;
            }
          }
          woke = true;
        }
        if (animating) {
          lastUse = performance.now();
          if (pace.busy && drawnRefresh !== refreshId && !scrolling.moving) {
            if (pace.showNow(ts + 0.5)) {
              drawnRefresh = refreshId;
              retrying = false;
            } else {
              retrying = true;
            }
          } else if (!framePending || now() - lastFrameSent > every * 2) {
            framePending = true;
            lastFrameSent = now();
            onFrame?.();
          }
          woke = true;
        } else if (pace.busy && drawnRefresh !== refreshId) {
          if (pace.showNow(ts + 0.5)) {
            drawnRefresh = refreshId;
            retrying = false;
          } else {
            retrying = true;
          }
          woke = true;
        }
        if (woke) wake();
      },
    },
    // Cancels macOS's own exit, so that `run` returns and the program ends normally.
    "applicationShouldTerminate:": {
      returns: "u64",
      call: () => {
        open = false;
        wake();
        return TERMINATE_CANCEL;
      },
    },
  });

  const { app, window, contentView, delegate, layer } = withAutoreleasePool(() => {
    const app = get(getClass("NSApplication"), selector("sharedApplication"))!;
    const delegate = create(delegateClass);
    setInteger(app, selector("setActivationPolicy:"), ACTIVATION_POLICY_REGULAR);
    setObject(app, selector("setDelegate:"), delegate);
    addQuitMenu(app, options.title);
    run(app, selector("finishLaunching"));

    const window = create(getClass("NSWindow"));
    const contentView = create(doomedViewClass());
    const layer = create(getClass("CALayer"));
    // In this order, the layer is ours and AppKit doesn't draw in it.
    setObject(contentView, selector("setLayer:"), layer);
    setBool(contentView, selector("setWantsLayer:"), true);
    setBool(window, selector("setReleasedWhenClosed:"), false);
    setInteger(window, selector("setStyleMask:"), STYLE_TITLED_CLOSABLE_MINIATURIZABLE_RESIZABLE);
    setObject(window, selector("setTitle:"), nsString(options.title));
    setBackground(window, background);
    if (isGlass) addGlass(window, contentView);
    else setObject(window, selector("setContentView:"), contentView);
    setPair(window, selector("setContentSize:"), options.width, options.height);
    run(window, selector("center"));
    setObject(window, selector("makeKeyAndOrderFront:"), null);
    setBool(app, selector("activateIgnoringOtherApps:"), true);
    // Not before this, because setting the size and showing the window can both resize it.
    setObject(window, selector("setDelegate:"), delegate);
    observe(app, selector("addObserver:forKeyPath:options:context:"), delegate, nsString("effectiveAppearance"), 0, null);

    return { app, window, contentView, delegate, layer };
  });

  const pictures = new Pictures(layer, background, undefined, undefined, shm, isGlass);
  const images = new RemoteImages(() => {
    used();
    pace.request();
  });
  const sounds = new SoundPlayers(openSound);
  const a11yTree = new AccessibilityTree(contentView);
  const detachA11y = attachAccessibility(contentView, () =>
    a11yTree.children(viewport.a11y(size().height), size().height, (node) => {
      const cx = node.x + node.width / 2;
      const cy = node.y + node.height / 2;
      viewport.tell({ type: "down", x: cx, y: cy, clicks: 1, shift: false });
      viewport.tell({ type: "up", x: cx, y: cy });
    }),
  );
  const placeOf = (drag: ObjectPointer) => {
    const [x, fromBottom] = structOf(drag, "draggingLocation", 2) as [number, number];
    return { x, y: size().height - fromBottom };
  };
  const noFiles = () => {
    used();
    takesFiles = false;
    filesAt = "";
    viewport.tell({ type: "filesOver" });
  };
  const stopDrops = takeDrops(contentView, {
    over(drag) {
      used();
      const at = placeOf(drag);
      // macOS asks again and again, also when nothing moves.
      if (filesAt !== (filesAt = `${at.x},${at.y}`)) viewport.tell({ type: "filesOver", ...at });
      return takesFiles;
    },
    left: noFiles,
    drop(drag) {
      const [at, files] = [placeOf(drag), droppedFiles(drag)];
      noFiles();
      if (files.length > 0) viewport.tell({ type: "files", files, ...at });
      return files.length > 0;
    },
  });
  const scaleOf = () => getNumber(window, selector("backingScaleFactor"));
  viewport.scale = scaleOf();
  const now = () => animation.CACurrentMediaTime() * 1000;
  const pace = new Pace(
    () => {
      // A picture for something else, such as new rows, is the only one for its refresh. Without this it would show the
      // position before.
      step();
      // The window can be on another display now.
      viewport.scale = scaleOf();
      const shown = pictures.show(images.place(viewport.shapes(size().height)), size(), viewport.scale);
      if (shown) {
        retrying = false;
        drawnRefresh = refreshId;
      }
      return shown;
    },
    () => refreshes,
    now,
  );

  /** Tells when the display refreshes. It also keeps a display with a changing rate at its fastest while the window is in use. */
  let link: ObjectPointer | undefined;
  function followDisplay(): void {
    withAutoreleasePool(() => {
      if (link) run(link, selector("invalidate"));
      link = undefined;
      const screen = get(window, selector("screen")) ?? get(getClass("NSScreen"), selector("mainScreen"));
      const make = selector("displayLinkWithTarget:selector:");
      // From macOS 14.
      if (!screen || !responds(screen, selector("respondsToSelector:"), make)) return;
      link = linkTo(screen, make, delegate, selector("refreshed:"))!;
      const fastest = Number(getInteger(screen, selector("maximumFramesPerSecond")));
      refreshes = { at: 0, every: 1000 / fastest };
      // Not less, because a display that slows down for one missing picture takes long to speed up again.
      setRange(link, selector("setPreferredFrameRateRange:"), fastest, fastest, fastest);
      // The run loop keeps it.
      addTo(link, selector("addToRunLoop:forMode:"), get(getClass("NSRunLoop"), selector("currentRunLoop")), nsString(RUN_LOOP_MODE));
    });
  }
  followDisplay();

  function readSize(): Size {
    const [, , width, height] = withAutoreleasePool(() => structOf(contentView, "frame", 4)) as [number, number, number, number];
    return { width, height };
  }
  /** Kept, because asking macOS for each picture takes long. */
  let current = readSize();
  const size = () => current;

  const scrolling = new Scrolling();
  const swipe = new Swipe();
  let pageWheelAt = -Infinity;
  /** The refresh that the last step was for. */
  let scrolledFor = -Infinity;
  /** Returns whether the window has to show something else. */
  function moveBy(by: number): boolean {
    if (by === 0) return false;
    lastUse = performance.now();
    const moved = viewport.scrollBy(by, size().height);
    if (moved) a11yTree.dirty();
    return moved;
  }
  /** Scrolls once for each refresh. */
  function step(refreshStart?: number): boolean {
    if (!scrolling.moving) return false;
    const start = refreshStart ?? refreshOf(refreshes, now()).start;
    // Not exactly the same time, because the display tells it a little differently each time.
    if (start - scrolledFor < refreshes.every / 2) return false;
    scrolledFor = start;
    return moveBy(scrolling.step(start, refreshes.every));
  }
  function scrollBy(by: number): void {
    if (moveBy(by)) pace.request();
  }

  /** Scrolls the page, or tells the app if the wheel is for something in the page. */
  function wheel(event: Extract<InputEvent, { type: "scroll" }>, at: number): void {
    if (event.by === 0 && !event.byX && event.zoom === undefined) return;
    // A page that already moves goes on, also when a list comes under the pointer.
    const isMoving = now() - pageWheelAt < GESTURE_MS;
    if (event.zoom !== undefined || !viewport.canScroll(size().height) || (!isMoving && viewport.takesWheel(event))) return viewport.tell(event);
    if (event.by === 0) return;
    pageWheelAt = now();
    scrolling.add(event.by, at, now(), refreshes.every);
  }

  /** Scrolls, and tells the app about a click or a key. Returns whether macOS should not handle it too. */
  function handle(event: ObjectPointer): boolean {
    const type = Number(getInteger(event, selector("type")));
    const flags = Number(getInteger(event, selector("modifierFlags")));
    const has = (modifier: number) => (flags & modifier) !== 0;
    // What someone clicks or types is about where the content is in the end.
    if (type === EVENT.keyDown || type === EVENT.mouseDown || type === EVENT.mouseUp || type === EVENT.mouseDragged) scrollBy(scrolling.rest());
    if (type === EVENT.keyDown) {
      const text = textOf(get(event, selector("characters")));
      const key = KEYS[text] ?? (has(MODIFIER.command) ? textOf(get(event, selector("charactersIgnoringModifiers"))).toLowerCase() : text);
      if (has(MODIFIER.command) && key === "v") {
        const pasteboard = get(getClass("NSPasteboard"), selector("generalPasteboard"))!;
        viewport.tell({ type: "paste", text: textOf(getObject(pasteboard, selector("stringForType:"), nsString(PASTEBOARD_TEXT))) });
        return true;
      }
      if (has(MODIFIER.command) && MENU_KEYS.has(key) && !has(MODIFIER.shift) && !has(MODIFIER.option)) return false;
      // Control characters, and the keys that AppKit gives private characters, don't type anything.
      const types = !KEYS[text] && !has(MODIFIER.command) && !has(MODIFIER.control) && !/[\u0000-\u001f\uf700-\uf8ff]/.test(text);
      viewport.tell({
        type: "key",
        key,
        text: types ? text : "",
        shift: has(MODIFIER.shift),
        option: has(MODIFIER.option),
        command: has(MODIFIER.command),
        control: has(MODIFIER.control),
        repeat: getBool(event, selector("isARepeat")),
      });
      // AppKit beeps for a key that no native control takes.
      return true;
    }
    if (type === EVENT.magnify) {
      const [x, fromBottom] = structOf(event, "locationInWindow", 2) as [number, number];
      viewport.tell({ type: "scroll", by: 0, x, y: size().height - fromBottom, zoom: 1 + getNumber(event, selector("magnification")) });
      return false;
    }
    if (type === EVENT.scrollWheel) {
      const step = getBool(event, selector("hasPreciseScrollingDeltas")) ? 1 : WHEEL_STEP;
      const by = -getNumber(event, selector("scrollingDeltaY")) * step;
      const byX = -getNumber(event, selector("scrollingDeltaX")) * step;
      const [x, fromBottom] = structOf(event, "locationInWindow", 2) as [number, number];
      wheel({ type: "scroll", by, byX, isSideways: swipe.isSideways(by, byX, now()), x, y: size().height - fromBottom, ...(has(MODIFIER.command) && { zoom: zoomOf(by) }) }, getNumber(event, selector("timestamp")) * 1000);
      return false;
    }
    if (type === EVENT.mouseExited) {
      if (trackingPointer && pointerInside) {
        pointerInside = false;
        viewport.tell({ type: "pointerLeave" });
      }
      return false;
    }
    if (type === EVENT.mouseMoved) {
      if (!trackingPointer) return false;
      const [x, fromBottom] = structOf(event, "locationInWindow", 2) as [number, number];
      const { width: w, height: h } = size();
      const y = h - fromBottom;
      if (x >= 0 && x <= w && y >= 0 && y <= h) {
        pointerInside = true;
        viewport.tell({ type: "pointer", x, y });
      } else if (pointerInside) {
        pointerInside = false;
        viewport.tell({ type: "pointerLeave" });
      }
      return false;
    }
    if (type !== EVENT.mouseDown && type !== EVENT.rightMouseDown && type !== EVENT.mouseUp && type !== EVENT.mouseDragged) return false;
    const [x, fromBottom] = structOf(event, "locationInWindow", 2) as [number, number];
    const y = size().height - fromBottom;
    if (type === EVENT.mouseUp) viewport.tell({ type: "up", x, y });
    else if (type === EVENT.mouseDragged) viewport.tell({ type: "move", x, y });
    else if (type === EVENT.rightMouseDown && y >= 0) {
      viewport.tell({
        type: "down",
        x,
        y,
        clicks: 1,
        shift: has(MODIFIER.shift),
        button: "right",
        command: has(MODIFIER.command),
        option: has(MODIFIER.option),
      });
    }
    // The title bar is above 0.
    else if (y >= 0) {
      viewport.tell({
        type: "down",
        x,
        y,
        clicks: Number(getInteger(event, selector("clickCount"))),
        shift: has(MODIFIER.shift),
        button: "left",
        command: has(MODIFIER.command),
        option: has(MODIFIER.option),
      });
    }
    return false;
  }

  function handlePendingEvents(): void {
    withAutoreleasePool(() => {
      const mode = nsString(RUN_LOOP_MODE);
      const next = selector("nextEventMatchingMask:untilDate:inMode:dequeue:");
      // Without a date this does not wait: it returns null when nothing is pending.
      let event: ObjectPointer | null;
      while ((event = getEvent(app, next, EVENT_MASK_ANY, null, mode, true))) {
        const type = Number(getInteger(event, selector("type")));
        if (type === WOKEN) continue;
        if (!NOT_USE.has(type)) lastUse = performance.now();
        // A click can open the file dialog while this goes on.
        if (choosing || !handle(event)) setObject(app, selector("sendEvent:"), event);
      }
    });
  }

  return {
    draw(shapes, page) {
      if (page?.background !== undefined && page.background !== background) {
        background = page.background;
        withAutoreleasePool(() => setBackground(window, background));
        pictures.setBackground(background);
      }
      framePending = false;
      viewport.draw(isGlass ? throughGlass(shapes) : shapes, page, size().height);
      if (page?.a11y !== undefined) a11yTree.dirty();
      lastUse = performance.now();
      // When driven by CADisplayLink, draw right away once per refresh instead of waiting for a JS timer.
      if (animating && drawnRefresh !== refreshId && !scrolling.moving && now() - refreshes.at < refreshes.every * 0.85) {
        if (pace.showNow()) {
          drawnRefresh = refreshId;
          return;
        }
      }
      pace.request();
    },

    animate(active) {
      if (active === animating) return;
      animating = active;
      if (active) {
        lastUse = performance.now();
        framePending = false;
        if (link) withAutoreleasePool(() => setBool(link!, selector("setPaused:"), false));
        wake();
      }
    },

    trackPointer(active) {
      if (active === trackingPointer) return;
      trackingPointer = active;
      if (!active) pointerInside = false;
      withAutoreleasePool(() => setBool(window, selector("setAcceptsMouseMovedEvents:"), active));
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
          const isRight = event.type === "down" && event.button === "right";
          const kind = isRight ? EVENT.rightMouseDown : { down: EVENT.mouseDown, move: EVENT.mouseDragged, up: EVENT.mouseUp }[event.type];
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
        } else if (event.type === "scroll") {
          if (event.x === undefined) scrollBy(event.by);
          else wheel(event, now());
        }
        else viewport.tell(event);
      });
    },

    setTitle(title) {
      withAutoreleasePool(() => setObject(window, selector("setTitle:"), nsString(title)));
    },

    setCursor(cursor) {
      withAutoreleasePool(() => {
        const sel = CURSOR_SELECTOR[cursor] ?? "arrowCursor";
        const nsCursor = get(getClass("NSCursor"), selector(sel));
        if (nsCursor) run(nsCursor, selector("set"));
      });
    },

    chooseFiles(choice) {
      if (choosing) return;
      choosing = true;
      showFileDialog(window, choice, (files) => {
        choosing = false;
        used();
        if (files.length > 0) viewport.tell({ type: "files", files });
      });
    },

    takeFiles: (active) => void (takesFiles = active),

    setFonts: (fonts) => void useFonts(fonts),
    setSounds: (playing) => sounds.set(playing),
    openUrl(url) {
      if (!isSafeExternalUrl(url)) return;
      withAutoreleasePool(() => {
        const nsUrl = getObject(getClass("NSURL"), selector("URLWithString:"), nsString(url));
        const workspace = get(getClass("NSWorkspace"), selector("sharedWorkspace"));
        if (nsUrl && workspace) getObject(workspace, selector("openURL:"), nsUrl);
      });
    },

    async run() {
      let wasInUse = true;
      let sleep: Sleep | undefined;
      let lookedForSleep = -Infinity;
      while (open) {
        if (choosing) runBriefly(app);
        else handlePendingEvents();
        if (step()) pace.request();
        if (animating && !link && (!framePending || now() - lastFrameSent >= refreshes.every)) {
          framePending = true;
          lastFrameSent = now();
          onFrame?.();
        }
        const inUse = animating || choosing || scrolling.moving || performance.now() - lastUse < IN_USE_MS;
        if (inUse !== wasInUse) {
          if (link) setBool(link, selector("setPaused:"), !inUse);
          if (!inUse) pictures.rest();
          wasInUse = inUse;
        }
        // Only at rest, because it needs a moment in which nothing else happens. On a busy computer that can take a few tries.
        if (!inUse && !sleep && performance.now() - lookedForSleep >= SLEEP_MS) {
          sleep = await findSleep(app, RUN_LOOP_MODE);
          lookedForSleep = performance.now();
          // Something can have happened since.
          continue;
        }
        // When CADisplayLink is active, it wakes CFRunLoop directly on every refresh for animating, scrolling, and deferred draws.
        if (sleep && !retrying && (link || (!scrolling.moving && !pace.busy))) {
          sleep(inUse ? (animating || scrolling.moving || pace.busy ? 16 : CHECK_MS.atRest) : SLEEP_MS);
          // Lets Bun do what ended the sleep.
          await Bun.sleep(0);
          continue;
        }
        // Also right after each refresh, so that the next picture has the most time. Less than 1 ms wouldn't sleep at all.
        const time = now();
        await Bun.sleep(inUse ? Math.min(animating ? 2 : CHECK_MS.inUse, Math.ceil(refreshOf(refreshes, time).next - time)) : CHECK_MS.atRest);
      }
      sounds.close();
      detachA11y();
      stopDrops();
      a11yTree.destroy();
    },
  };
}
