import { cp, mkdir, rm, stat, symlink } from "node:fs/promises";
import { join } from "node:path";
import type { BurgerConfig } from "../src";
import { build } from "./build";
import { outputPath, type Project } from "./project";

const text = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

/** `hidden` is for tests: it keeps the app out of the Dock from the moment it opens. */
const infoPlist = (config: BurgerConfig, hidden: boolean) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key><string>${text(config.name)}</string>
  <key>CFBundleIdentifier</key><string>${text(config.id)}</string>
  <key>CFBundleName</key><string>${text(config.name)}</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${text(config.version)}</string>
  <key>CFBundleVersion</key><string>${text(config.version)}</string>
  <key>NSHighResolutionCapable</key><true/>${hidden ? "\n  <key>LSUIElement</key><true/>" : ""}
</dict>
</plist>
`;

/** What macOS otherwise forbids an app that is signed for release. Apple accepts both for notarized apps. */
const ENTITLEMENTS = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <!-- Running machine code that isn't part of the .app, which is what updates are. -->
  <key>com.apple.security.cs.disable-library-validation</key><true/>
  <!-- Bun's JIT, which runs the framework's own code for the window. -->
  <key>com.apple.security.cs.allow-jit</key><true/>
</dict>
</plist>
`;

/** Packages the app as a .app inside a disk image. */
export async function buildDmg(project: Project): Promise<void> {
  if (process.platform !== "darwin") throw new Error("A .dmg can only be built on macOS");
  const { config } = project;

  // Both are needed for a public release. Without them the app only opens freely on the Mac that built it.
  const identity = process.env.MAC_SIGN_IDENTITY;
  const notaryProfile = process.env.MAC_NOTARY_PROFILE;
  if (notaryProfile && !identity) throw new Error("Apple only notarizes signed apps: set MAC_SIGN_IDENTITY too");

  const staging = outputPath(project, "dmg");
  const contents = join(staging, `${config.name}.app`, "Contents");
  const image = outputPath(project, `${config.name}.dmg`);

  const executable = await build(project);
  await rm(staging, { recursive: true, force: true });
  await mkdir(join(contents, "MacOS"), { recursive: true });
  await cp(executable, join(contents, "MacOS", config.name));
  await Bun.write(join(contents, "Info.plist"), infoPlist(config, process.env.BURGER_HIDDEN === "1"));

  // Updates never change the .app, so this signature stays valid. The hardened
  // runtime is what Apple requires, and "-" signs without a certificate.
  const app = join(staging, `${config.name}.app`);
  const timestamp = identity ? "--timestamp" : "--timestamp=none";
  const entitlements = outputPath(project, "entitlements.plist");
  await Bun.write(entitlements, ENTITLEMENTS);
  await Bun.$`codesign --force --options runtime --entitlements ${entitlements} ${timestamp} --sign ${identity ?? "-"} ${app}`;
  await Bun.$`codesign --verify --strict ${app}`;

  // People install the app by dragging it onto this link.
  await symlink("/Applications", join(staging, "Applications"));
  // hdiutil sometimes makes the image too small when it works out the size itself. Unused space compresses to almost nothing.
  const megabytes = Math.ceil((await stat(executable)).size / 1_000_000) + 50;
  await Bun.$`hdiutil create -volname ${config.name} -srcfolder ${staging} -size ${megabytes}m -format UDZO -ov ${image}`.quiet();
  await rm(staging, { recursive: true });

  if (identity) await Bun.$`codesign --timestamp --sign ${identity} ${image}`;
  if (notaryProfile) {
    await Bun.$`xcrun notarytool submit ${image} --keychain-profile ${notaryProfile} --wait`;
    await Bun.$`xcrun stapler staple ${image}`;
  }
  console.log(`Built ${image}`);
}
