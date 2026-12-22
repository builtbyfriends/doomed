import type { Pointer } from "bun:ffi";
import { cstring, defineClass, getClass, loadFramework, message, selector, withAutoreleasePool } from "./objc";

/** Colors are 0xRRGGBB. Positions and sizes are logical pixels from the top left. */
export interface WindowOptions {
  title: string;
  width: number;
  height: number;
  background: number;
}

export interface Square {
  x: number;
  y: number;
  size: number;
  color: number;
}

loadFramework("AppKit", "NSBeep");

const get = message({ args: ["ptr", "ptr"], returns: "ptr" });
const getWithText = message({ args: ["ptr", "ptr", "ptr"], returns: "ptr" });
const getColor = message({ args: ["ptr", "ptr", "f64", "f64", "f64", "f64"], returns: "ptr" });
const getEvent = message({ args: ["ptr", "ptr", "u64", "ptr", "ptr", "bool"], returns: "ptr" });
const initMenuItem = message({ args: ["ptr", "ptr", "ptr", "ptr", "ptr"], returns: "ptr" });
const run = message({ args: ["ptr", "ptr"], returns: "void" });
const setObject = message({ args: ["ptr", "ptr", "ptr"], returns: "void" });
const setBool = message({ args: ["ptr", "ptr", "bool"], returns: "void" });
const setInteger = message({ args: ["ptr", "ptr", "i64"], returns: "void" });
const setPair = message({ args: ["ptr", "ptr", "f64", "f64"], returns: "void" });

// Values from the AppKit headers.
const ACTIVATION_POLICY_REGULAR = 0;
const STYLE_TITLED_CLOSABLE_MINIATURIZABLE_RESIZABLE = 1 | 2 | 4 | 8;
const EVENT_MASK_ANY = 0xffff_ffff_ffff_ffffn;
const TERMINATE_CANCEL = 0;

const FRAME_MS = 1000 / 60;

const create = (type: Pointer): Pointer => get(get(type, selector("alloc")), selector("init"))!;

const nsString = (text: string): Pointer =>
  getWithText(getClass("NSString"), selector("stringWithUTF8String:"), cstring(text))!;

function nsColor(rgb: number): Pointer {
  const channel = (shift: number) => ((rgb >> shift) & 0xff) / 255;
  return getColor(
    getClass("NSColor"),
    selector("colorWithSRGBRed:green:blue:alpha:"),
    channel(16),
    channel(8),
    channel(0),
    1,
  )!;
}

/** Adds the application menu, which is what makes Cmd-Q work. */
function addQuitMenu(app: Pointer, title: string): void {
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

/** Opens the window. The proof of concept supports one window per program. */
export function openWindow(options: WindowOptions) {
  let open = true;
  let squareView: Pointer | undefined;

  const delegateClass = defineClass("SquareDelegate", "NSObject", {
    "windowWillClose:": {
      returns: "void",
      call: () => {
        open = false;
      },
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
  const contentViewClass = defineClass("SquareContentView", "NSView", {
    isFlipped: { returns: "bool", call: () => true },
  });

  const { app, contentView } = withAutoreleasePool(() => {
    const app = get(getClass("NSApplication"), selector("sharedApplication"))!;
    const delegate = create(delegateClass);
    setInteger(app, selector("setActivationPolicy:"), ACTIVATION_POLICY_REGULAR);
    setObject(app, selector("setDelegate:"), delegate);
    addQuitMenu(app, options.title);
    run(app, selector("finishLaunching"));

    const window = create(getClass("NSWindow"));
    const contentView = create(contentViewClass);
    setBool(window, selector("setReleasedWhenClosed:"), false);
    setInteger(window, selector("setStyleMask:"), STYLE_TITLED_CLOSABLE_MINIATURIZABLE_RESIZABLE);
    setObject(window, selector("setTitle:"), nsString(options.title));
    setObject(window, selector("setBackgroundColor:"), nsColor(options.background));
    setObject(window, selector("setDelegate:"), delegate);
    setObject(window, selector("setContentView:"), contentView);
    setPair(window, selector("setContentSize:"), options.width, options.height);
    run(window, selector("center"));
    setObject(window, selector("makeKeyAndOrderFront:"), null);
    setBool(app, selector("activateIgnoringOtherApps:"), true);

    return { app, contentView };
  });

  function handlePendingEvents(): void {
    withAutoreleasePool(() => {
      const mode = nsString("kCFRunLoopDefaultMode");
      const next = selector("nextEventMatchingMask:untilDate:inMode:dequeue:");
      // Without a date this does not wait: it returns null when nothing is pending.
      let event: Pointer | null;
      while ((event = getEvent(app, next, EVENT_MASK_ANY, null, mode, true))) {
        setObject(app, selector("sendEvent:"), event);
      }
    });
  }

  return {
    /** Draws the square, or moves and recolors it if it is already there. */
    drawSquare(square: Square): void {
      withAutoreleasePool(() => {
        if (!squareView) {
          squareView = create(getClass("NSView"));
          setBool(squareView, selector("setWantsLayer:"), true);
          setObject(contentView, selector("addSubview:"), squareView);
        }
        setPair(squareView, selector("setFrameOrigin:"), square.x, square.y);
        setPair(squareView, selector("setFrameSize:"), square.size, square.size);
        const color = get(nsColor(square.color), selector("CGColor"));
        setObject(get(squareView, selector("layer")), selector("setBackgroundColor:"), color);
      });
    },

    /** Handles window events until the window closes. JavaScript timers and I/O keep running. */
    async run(): Promise<void> {
      while (open) {
        handlePendingEvents();
        await Bun.sleep(FRAME_MS);
      }
    },
  };
}
