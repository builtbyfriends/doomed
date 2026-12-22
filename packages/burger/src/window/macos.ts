import type { Pointer } from "bun:ffi";
import { cstring, defineClass, getClass, loadFramework, message, selector, withAutoreleasePool } from "./objc";
import type { AppWindow, WindowOptions } from ".";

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
const ACTIVATION_POLICY_PROHIBITED = 2;
const STYLE_BORDERLESS = 0;
const STYLE_TITLED_CLOSABLE_MINIATURIZABLE_RESIZABLE = 1 | 2 | 4 | 8;
const EVENT_MASK_ANY = 0xffff_ffff_ffff_ffffn;
const TERMINATE_CANCEL = 0;

const FRAME_MS = 1000 / 60;

/**
 * For tests, so that they don't get in the way of whoever uses the Mac. The window is real and other
 * programs can capture it, but it is far outside every display, and macOS never lets the app come to the
 * front or have a Dock icon.
 */
const HIDDEN = process.env.BURGER_HIDDEN === "1";
const FAR_AWAY = -16_000;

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

/** Opens the window. The framework supports one window per app so far. */
export function openWindow(options: WindowOptions): AppWindow {
  let open = true;
  /** One for each rectangle, in the same order. */
  const views: Pointer[] = [];

  const delegateClass = defineClass("BurgerDelegate", "NSObject", {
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
  const contentViewClass = defineClass("BurgerContentView", "NSView", {
    isFlipped: { returns: "bool", call: () => true },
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
    setObject(window, selector("setDelegate:"), delegate);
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

    return { app, window, contentView };
  });

  function addView(): Pointer {
    const view = create(getClass("NSView"));
    setBool(view, selector("setWantsLayer:"), true);
    setObject(contentView, selector("addSubview:"), view);
    return view;
  }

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
    draw(rectangles) {
      withAutoreleasePool(() => {
        rectangles.forEach(({ x, y, width, height, color }, index) => {
          const view = (views[index] ??= addView());
          setPair(view, selector("setFrameOrigin:"), x, y);
          setPair(view, selector("setFrameSize:"), width, height);
          setObject(get(view, selector("layer"))!, selector("setBackgroundColor:"), get(nsColor(color), selector("CGColor")));
        });
        for (const view of views.splice(rectangles.length)) {
          run(view, selector("removeFromSuperview"));
          run(view, selector("release"));
        }
      });
    },

    setTitle(title) {
      withAutoreleasePool(() => setObject(window, selector("setTitle:"), nsString(title)));
    },

    async run() {
      while (open) {
        handlePendingEvents();
        await Bun.sleep(FRAME_MS);
      }
    },
  };
}
