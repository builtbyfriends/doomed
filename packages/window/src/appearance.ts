// Whether the computer uses its dark theme. Both processes read this when they start. After that, the window tells the
// app's code when it changes.
import { getClass, loadFramework, message, nsString, selector, withAutoreleasePool } from "./objc";

const get = message({ args: ["ptr", "ptr"], returns: "ptr" });
const getBool = message({ args: ["ptr", "ptr"], returns: "bool" });
const getObject = message({ args: ["ptr", "ptr", "ptr"], returns: "ptr" });

/** macOS only. */
export function macosIsDark(): boolean {
  loadFramework("Foundation", "NSUserName");
  return withAutoreleasePool(() => {
    const settings = get(getClass("NSUserDefaults"), selector("standardUserDefaults"));
    // There is none for the light theme. With "Auto", macOS changes it during the day.
    return getObject(settings, selector("stringForKey:"), nsString("AppleInterfaceStyle")) !== null;
  });
}

/** macOS only: reads the OS "Reduce motion" accessibility preference (WCAG 2.3.3). */
export function macosReduceMotion(): boolean {
  if (process.platform !== "darwin") return false;
  try {
    loadFramework("AppKit", "NSBeep");
    return withAutoreleasePool(() => {
      const workspace = get(getClass("NSWorkspace"), selector("sharedWorkspace"));
      return workspace ? Boolean(getBool(workspace, selector("accessibilityDisplayShouldReduceMotion"))) : false;
    });
  } catch {
    return false;
  }
}
