import { rm, stat, symlink } from "node:fs/promises";
import { join } from "node:path";
import { compile } from "./compile";
import { fileNameOf, outputPath, type Project } from "./project";
import { addLatest } from "./releases";
import { recordState } from "./saved-shape";
import { assembleSignedAppBundle, provisioningProfilePath, signingIdentity } from "./sign";

/** Packages the app as a .app inside a disk image. */
export async function buildDmg(project: Project): Promise<void> {
  if (process.platform !== "darwin") throw new Error("A .dmg can only be built on macOS");
  const { config } = project;

  // Both are needed for a public release. Without them the app only opens freely on the Mac that built it.
  const identity = signingIdentity();
  const notaryProfile = process.env.MAC_NOTARY_PROFILE;
  const profilePath = provisioningProfilePath(project);
  if (notaryProfile && !identity) throw new Error("Apple only notarizes signed apps: set MAC_SIGN_IDENTITY too");
  if (profilePath && !identity) {
    throw new Error("A macOS provisioning profile requires MAC_SIGN_IDENTITY (restricted Data Protection Keychain entitlements cannot be ad-hoc signed)");
  }

  const staging = outputPath(project, "dmg");
  const image = outputPath(project, `${fileNameOf(config)}.dmg`);

  const version = Date.now();
  const compiled = await compile(project, version);
  const { executable } = await assembleSignedAppBundle(project, compiled, staging);

  // Signing the app as a whole changed the executable, and updates have to start from what is on people's computers.
  await addLatest(project, { version, executable: await Bun.file(executable).bytes() });

  await recordState(project);

  // People install the app by dragging it onto this link.
  await symlink("/Applications", join(staging, "Applications"));
  // hdiutil sometimes makes the image too small when it works out the size itself. Unused space compresses to almost nothing.
  const megabytes = Math.ceil((await stat(executable)).size / 1_000_000) + 50;
  await Bun.$`hdiutil create -volname ${fileNameOf(config)} -srcfolder ${staging} -size ${megabytes}m -format UDZO -ov ${image}`.quiet();
  await rm(staging, { recursive: true });

  if (identity) await Bun.$`codesign --timestamp --sign ${identity} ${image}`;
  if (notaryProfile) {
    await Bun.$`xcrun notarytool submit ${image} --keychain-profile ${notaryProfile} --wait`;
    await Bun.$`xcrun stapler staple ${image}`;
  }
  console.log(`Built ${image}`);
}
