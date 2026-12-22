import type { DoomedConfig } from "../src";

const text = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

/** `DOOMED_HIDDEN` is for tests: it keeps the app out of the Dock and out of the front from the moment it opens. */
export const infoPlist = (config: DoomedConfig) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key><string>${text(config.name)}</string>
  <key>CFBundleIdentifier</key><string>${text(config.id)}</string>
  <key>CFBundleName</key><string>${text(config.name)}</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${text(config.version)}</string>
  <key>CFBundleVersion</key><string>${text(config.version)}</string>
  <key>NSHighResolutionCapable</key><true/>${process.env.DOOMED_HIDDEN === "1" ? "\n  <key>LSBackgroundOnly</key><true/>" : ""}
</dict>
</plist>
`;
