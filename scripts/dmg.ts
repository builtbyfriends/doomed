// Packages the app as Square.app inside a disk image. Runs on macOS only.
import { cp, mkdir, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import config from "../burger.config";
import { version } from "../package.json";
import { build } from "./build";

if (process.platform !== "darwin") throw new Error("A .dmg can only be built on macOS");

// Both are needed for a public release. Without them the app only opens freely on the Mac that built it.
const identity = process.env.MAC_SIGN_IDENTITY;
const notaryProfile = process.env.MAC_NOTARY_PROFILE;
if (notaryProfile && !identity) throw new Error("Apple only notarizes signed apps: set MAC_SIGN_IDENTITY too");

const dist = join(import.meta.dir, "..", "dist");
const staging = join(dist, "dmg");
const contents = join(staging, `${config.name}.app`, "Contents");
const image = join(dist, `${config.name}.dmg`);

const executable = await build();
await rm(staging, { recursive: true, force: true });
await mkdir(join(contents, "MacOS"), { recursive: true });
await cp(executable, join(contents, "MacOS", config.name));
await Bun.write(
  join(contents, "Info.plist"),
  `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key><string>${config.name}</string>
  <key>CFBundleIdentifier</key><string>${config.id}</string>
  <key>CFBundleName</key><string>${config.name}</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${version}</string>
  <key>CFBundleVersion</key><string>${version}</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
`,
);

// Updates never change the .app, so this signature stays valid. The hardened
// runtime is what Apple requires, and "-" signs without a certificate.
const app = join(staging, `${config.name}.app`);
const timestamp = identity ? "--timestamp" : "--timestamp=none";
await Bun.$`codesign --force --options runtime ${timestamp} --sign ${identity ?? "-"} ${app}`;
await Bun.$`codesign --verify --strict ${app}`;

// People install the app by dragging it onto this link.
await symlink("/Applications", join(staging, "Applications"));
await Bun.$`hdiutil create -volname ${config.name} -srcfolder ${staging} -format UDZO -ov ${image}`.quiet();
await rm(staging, { recursive: true });

if (identity) await Bun.$`codesign --timestamp --sign ${identity} ${image}`;
if (notaryProfile) {
  await Bun.$`xcrun notarytool submit ${image} --keychain-profile ${notaryProfile} --wait`;
  await Bun.$`xcrun stapler staple ${image}`;
}
console.log(`Built ${image}`);
