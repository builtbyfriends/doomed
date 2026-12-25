import type { DoomedConfig } from "@doomed/protocol/config";
import { fileNameOf } from "./project";

const text = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

export const infoPlist = (config: DoomedConfig) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key><string>${text(fileNameOf(config))}</string>
  <key>CFBundleIdentifier</key><string>${text(config.id)}</string>
  <key>CFBundleName</key><string>${text(config.name)}</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${text(config.version)}</string>
  <key>CFBundleVersion</key><string>${text(config.version)}</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
`;
