// Whether the computer uses its dark theme. Both processes read this when they start. After that, the window tells the
// app's code when it changes.
import { getClass, loadFramework, message, nsString, selector, withAutoreleasePool } from "./objc";

const get = message({ args: ["ptr", "ptr"], returns: "ptr" });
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
