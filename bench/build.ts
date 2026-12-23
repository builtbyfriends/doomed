// Builds each app the way its framework releases one, as build/<Name>.app.
import { cp, mkdir, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const HERE = import.meta.dir;
const BUILD = join(HERE, "build");
const app = (name: string) => join(HERE, "apps", name);

export interface Framework {
  name: string;
  /** The app's file name, without `.app`. */
  file: string;
  /** Nothing has the focus when it opens, so the first Tab goes to the first input. */
  tabFirst?: boolean;
  /** The framework's own .dmg, when its users get something else than the app in `build/`. */
  release?: string;
  build(): Promise<void>;
}

const infoPlist = (file: string) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key><string>${file}</string>
  <key>CFBundleIdentifier</key><string>dev.doomed.bench.${file}</string>
  <key>CFBundleName</key><string>${file}</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
`;

export const bundle = (file: string) => join(BUILD, `${file}.app`);

/** Makes an executable into an app. */
async function wrap(file: string, executable: string): Promise<void> {
  const contents = join(bundle(file), "Contents");
  await rm(bundle(file), { recursive: true, force: true });
  await mkdir(join(contents, "MacOS"), { recursive: true });
  await cp(executable, join(contents, "MacOS", file));
  await Bun.write(join(contents, "Info.plist"), infoPlist(file));
  await Bun.$`codesign --force --sign - ${bundle(file)}`.quiet();
}

async function take(file: string, from: string): Promise<void> {
  await rm(bundle(file), { recursive: true, force: true });
  await Bun.$`ditto ${from} ${bundle(file)}`;
}

let page: Promise<string> | undefined;
/** The page for the frameworks that show one. */
const buildPage = () =>
  (page ??= (async () => {
    await Bun.$`bun install --frozen-lockfile`.cwd(app("web")).quiet();
    await Bun.$`bun build ./index.html --production --minify --public-path ./ --outdir dist`.cwd(app("web")).quiet();
    return join(app("web"), "dist");
  })());

/** The colors of the test app, which are the same in every framework. The others have them in their own code. */
const DARK = {
  background: 0x161615,
  surface: 0x222220,
  border: 0x3d3d39,
  text: 0xededea,
  muted: 0xa0a09a,
  accent: 0x3b6bdc,
  accentBorder: 0x2c4580,
};

/** A copy of Doomed that only has other color values, because an app can't set them yet. */
async function darkDoomed(): Promise<string> {
  const [source, copy] = [join(HERE, "..", "packages", "doomed"), join(BUILD, "doomed")];
  await rm(copy, { recursive: true, force: true });
  for (const name of ["cli", "src", "package.json", "tsconfig.json"]) await cp(join(source, name), join(copy, name), { recursive: true });
  const tokens = join(copy, "src", "ui", "tokens.ts");
  let code = await Bun.file(tokens).text();
  for (const [name, value] of Object.entries(DARK)) {
    const line = new RegExp(`^  ${name}: 0x[0-9a-f]{6},$`, "m");
    if (!line.test(code)) throw new Error(`Doomed has no color named ${name}`);
    code = code.replace(line, `  ${name}: 0x${value.toString(16).padStart(6, "0")},`);
  }
  await Bun.write(tokens, code);
  return copy;
}

/** Tauri needs an icon. This one is a square. */
function icon(size: number): Uint8Array {
  const chunk = (type: string, data: Uint8Array) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [length, crc] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    crc.writeUInt32BE(Bun.hash.crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 4, Buffer.from([0x3b, 0x6b, 0xdc, 0xff]))]);
  const pixels = deflateSync(Buffer.concat(Array.from({ length: size }, () => row)));
  return Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", header), chunk("IDAT", pixels), chunk("IEND", Buffer.alloc(0))]);
}

const swift = async (file: string, source: string, ...flags: string[]) => {
  const executable = join(BUILD, `${file}.bin`);
  await Bun.$`xcrun --sdk macosx swiftc -O ${flags} ${source} -o ${executable}`;
  return executable;
};

export const buildObserver = () => swift("observe", join(HERE, "observe.swift"), "-swift-version", "5", "-parse-as-library");

export const FRAMEWORKS: Record<string, Framework> = {
  doomed: {
    name: "Doomed",
    file: "BenchDoomed",
    tabFirst: true,
    async build() {
      const [directory, mount] = [app("doomed"), join(BUILD, "mounted")];
      await mkdir(join(directory, "node_modules"), { recursive: true });
      await rm(join(directory, "node_modules", "doomed"), { force: true });
      const framework = await darkDoomed();
      await symlink(framework, join(directory, "node_modules", "doomed"));
      await Bun.$`bun ${join(framework, "cli", "index.ts")} dmg`.cwd(directory);
      await Bun.$`hdiutil attach ${join(directory, "dist", "BenchDoomed.dmg")} -nobrowse -readonly -mountpoint ${mount}`.quiet();
      try {
        await take(this.file, join(mount, "BenchDoomed.app"));
      } finally {
        await Bun.$`hdiutil detach ${mount}`.quiet();
      }
    },
  },
  electron: {
    name: "Electron",
    file: "BenchElectron",
    async build() {
      const directory = app("electron");
      await Bun.$`bun install --frozen-lockfile`.cwd(directory).quiet();
      const staging = join(BUILD, "electron");
      await rm(staging, { recursive: true, force: true });
      await cp(await buildPage(), join(staging, "app", "web"), { recursive: true });
      for (const file of ["main.js", "package.json"]) await cp(join(directory, file), join(staging, "app", file));
      await Bun.$`bunx electron-packager ${join(staging, "app")} BenchElectron --electron-version=45.8.2 --asar --out=${join(staging, "out")}`.cwd(directory);
      await take(this.file, join(staging, "out", `BenchElectron-darwin-${process.arch}`, "BenchElectron.app"));
    },
  },
  tauri: {
    name: "Tauri",
    file: "BenchTauri",
    async build() {
      const directory = app("tauri");
      await buildPage();
      await Bun.$`bun install --frozen-lockfile`.cwd(directory).quiet();
      await Bun.write(join(directory, "src-tauri", "icons", "icon.png"), icon(512));
      await Bun.$`bunx tauri build --bundles app`.cwd(directory);
      await take(this.file, join(directory, "src-tauri", "target", "release", "bundle", "macos", "BenchTauri.app"));
    },
  },
  electrobun: {
    name: "Electrobun",
    file: "BenchElectrobun",
    // Its users download an installer that has the app in a smaller form.
    release: join(app("electrobun"), "artifacts", `macos-${process.arch}-BenchElectrobun.dmg`),
    async build() {
      const directory = app("electrobun");
      await rm(join(directory, "dist"), { recursive: true, force: true });
      await cp(await buildPage(), join(directory, "dist"), { recursive: true });
      await Bun.$`bun install --frozen-lockfile`.cwd(directory).quiet();
      await Bun.$`bunx electrobun prepare`.cwd(directory);
      await Bun.$`bunx electrobun build --env=stable`.cwd(directory);
      // The release is an installer that unpacks the real app when it first opens. The real app is what people then use.
      const packed = join(directory, "build", `stable-macos-${process.arch}`, "BenchElectrobun.app", "Contents", "Resources");
      const [archive] = await Array.fromAsync(new Bun.Glob("*.tar.zst").scan(packed));
      if (!archive) throw new Error("Electrobun's release has no packed app");
      const staging = join(BUILD, "electrobun");
      await rm(staging, { recursive: true, force: true });
      await mkdir(staging, { recursive: true });
      await Bun.$`tar -xf ${join(packed, archive)} -C ${staging}`;
      await take(this.file, join(staging, "BenchElectrobun.app"));
    },
  },
  swiftui: {
    name: "SwiftUI",
    file: "BenchSwiftUI",
    async build() {
      await wrap(this.file, await swift(this.file, join(app("swiftui"), "Bench.swift"), "-parse-as-library"));
    },
  },
  rune: {
    name: "Rune",
    file: "BenchRune",
    tabFirst: true,
    async build() {
      await Bun.$`cargo +1.99.1 build --release --locked`.cwd(app("rune"));
      await wrap(this.file, join(app("rune"), "target", "release", "bench-rune"));
    },
  },
  control: {
    name: "Bare AppKit",
    file: "BenchControl",
    async build() {
      await wrap(this.file, await swift(this.file, join(app("control"), "main.swift"), "-swift-version", "5"));
    },
  },
};
