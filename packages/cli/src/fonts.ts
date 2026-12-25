// Puts the files of `design.fonts` into the config, so that the app needs no files next to it.
import { existsSync } from "node:fs";
import { extname, resolve } from "node:path";
import type { DoomedConfig } from "@doomed/protocol/config";
import type { FontFiles, Fonts } from "@doomed/protocol/tokens";

const TYPES: Record<string, string> = { ".ttf": "font/ttf", ".otf": "font/otf" };

async function dataUrl(directory: string, place: string, file: string): Promise<string> {
  if (file.startsWith("data:")) return file;
  const type = TYPES[extname(file).toLowerCase()];
  if (!type) throw new Error(`design.fonts.${place} is "${file}". Use a .ttf or .otf file, because not every computer reads others`);
  const path = resolve(directory, file);
  if (!existsSync(path)) throw new Error(`design.fonts.${place}: there is no ${path}`);
  return `data:${type};base64,${Buffer.from(await Bun.file(path).arrayBuffer()).toString("base64")}`;
}

/** The config with `data:` URLs in place of the font files. */
export async function withFontData(config: DoomedConfig, directory: string): Promise<DoomedConfig> {
  if (!config.design?.fonts) return config;
  const fonts: Fonts = {};
  for (const [family, files] of Object.entries(config.design.fonts) as [keyof Fonts, FontFiles][]) {
    const loaded = await Promise.all(Object.entries(files).map(async ([face, file]) => [face, await dataUrl(directory, `${family}.${face}`, file)]));
    fonts[family] = Object.fromEntries(loaded) as FontFiles;
  }
  return { ...config, design: { ...config.design, fonts } };
}
