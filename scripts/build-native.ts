// Builds the Rust library and copies it to one fixed name, so that
// src/window.ts can embed it with the same import on every platform.
import { suffix } from "bun:ffi";
import { copyFile, mkdir } from "node:fs/promises";

const root = `${import.meta.dir}/..`;
const cargo = Bun.spawnSync(
  ["cargo", "build", "--release", "--locked", "--manifest-path", `${root}/native/Cargo.toml`, "--target-dir", `${root}/native/target`],
  { stdio: ["inherit", "inherit", "inherit"] },
);
if (cargo.exitCode !== 0) process.exit(cargo.exitCode || 1);

const prefix = process.platform === "win32" ? "" : "lib";
await mkdir(`${root}/dist`, { recursive: true });
await copyFile(`${root}/native/target/release/${prefix}square_native.${suffix}`, `${root}/dist/square_native.lib`);
