import { outputPath, type Project } from "./project";

/** The Developer ID certificate to sign with. Without one, apps only open freely on the Mac that built them. */
export const signingIdentity = (): string | undefined => process.env.MAC_SIGN_IDENTITY;

/** What macOS otherwise forbids an app that is signed for release. Apple accepts it for notarized apps. */
const ENTITLEMENTS = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <!-- Bun makes small pieces of machine code to call the system's own functions, such as those for windows. -->
  <key>com.apple.security.cs.allow-jit</key><true/>
</dict>
</plist>
`;

/** Signs an app or an executable for macOS, the same way for both. Does nothing on other systems. */
export async function signExecutable(project: Project, path: string): Promise<void> {
  if (process.platform !== "darwin") return;
  const identity = signingIdentity();
  const entitlements = outputPath(project, "entitlements.plist");
  await Bun.write(entitlements, ENTITLEMENTS);
  // The hardened runtime is what Apple requires, and "-" signs without a certificate.
  const timestamp = identity ? "--timestamp" : "--timestamp=none";
  await Bun.$`codesign --force --options runtime --entitlements ${entitlements} ${timestamp} --sign ${identity ?? "-"} ${path}`.quiet();
}
