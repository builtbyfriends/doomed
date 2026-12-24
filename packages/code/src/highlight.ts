// Finds the colors of code with Shiki, which Pierre's diffs use too. An app only contains the languages that it names.
import { getFiletypeFromFileName } from "@pierre/diffs";
import { createHighlighterCoreSync, type HighlighterCore } from "@shikijs/core";
import { createJavaScriptRawEngine } from "@shikijs/engine-javascript/raw";
import type { CodeColor } from "doomed";

/** What a file of `@shikijs/langs-precompiled` has as its default export. The first code shows about 4 times faster than with `@shikijs/langs`. */
export type Language = NonNullable<Parameters<typeof createHighlighterCoreSync>[0]["langs"]>[number];

/** A part of a line with one color. Without a color, it has the color of normal text. */
export interface CodeRun<Name extends string = CodeColor> {
  text: string;
  color?: Name;
}

export interface Highlighter<Name extends string = CodeColor> {
  /** The lines of a file, each in parts. The path says which language it is. */
  lines(path: string, code: string): CodeRun<Name>[][];
}

export interface HighlighterOptions<Name extends string> {
  /** Your own names in place of Doomed's 6 code colors, with the TextMate scopes of each. The longest scope that fits decides. `Diff` only knows Doomed's. */
  scopes: Record<Name, readonly string[]>;
  /** Scopes that look like normal text, though a shorter one of another name fits them too. */
  plain?: readonly string[];
}

/** Which names of a TextMate grammar have which color. */
const SCOPES: Record<CodeColor, readonly string[]> = {
  keyword: ["keyword", "storage", "variable.language", "entity.name.tag"],
  string: ["string", "markup.inline.raw"],
  number: ["constant"],
  comment: ["comment", "punctuation.definition.comment"],
  function: ["entity.name.function", "support.function", "entity.other.attribute-name"],
  type: ["entity.name.type", "entity.name.class", "support.type", "support.class", "support.type.property-name"],
};
/** Signs such as `+` and `=>`, and code in a template string. */
const SIGNS = ["keyword.operator", "storage.type.function.arrow", "meta.template.expression"];
const PLAIN = "#FFFFFF";
/** Shiki only gives back colors. These stand for the names, and never show. */
const markerOf = (at: number) => `#0000${(at + 1).toString(16).toUpperCase().padStart(2, "0")}`;

const themeOf = (scopes: Record<string, readonly string[]>, plain: readonly string[]) => ({
  name: "doomed",
  type: "dark" as const,
  fg: PLAIN,
  bg: "#000000",
  settings: [
    { settings: { foreground: PLAIN } },
    ...Object.values(scopes).map((scope, at) => ({ scope: [...scope], settings: { foreground: markerOf(at) } })),
    { scope: [...plain], settings: { foreground: PLAIN } },
  ],
});

/** Longer code has no colors, because finding them would stop the app for too long. Pierre's limit is the same. */
const MAX_LENGTH = 100_000;
const MAX_LINE_LENGTH = 1_000;
/** How many files keep their colors, so that folding or typing a note doesn't look for them again. */
const KEPT = 40;

export const plainLines = (code: string): { text: string }[][] => code.split("\n").map((text) => (text ? [{ text }] : []));

/** The patterns of the other package are text, which would need a translator in the app. */
function isPrecompiled(value: unknown): boolean {
  if (typeof value !== "object" || value === null || value instanceof RegExp) return true;
  return Object.entries(value).every(([name, inside]) => (["match", "begin", "end", "while"].includes(name) ? typeof inside !== "string" : isPrecompiled(inside)));
}

/**
 * Highlights the languages that an app names:
 *
 * ```ts
 * import typescript from "@shikijs/langs-precompiled/typescript";
 * export const code = highlighter([typescript]);
 * ```
 *
 * An app with more colors than Doomed's 6 passes `scopes`, and gets its own names back.
 */
export function highlighter(languages: Language[]): Highlighter;
export function highlighter<Name extends string>(languages: Language[], options: HighlighterOptions<Name>): Highlighter<Name>;
export function highlighter(languages: Language[], { scopes, plain = [] }: HighlighterOptions<string> = { scopes: SCOPES, plain: SIGNS }): Highlighter<any> {
  const nameOf = new Map(Object.keys(scopes).map((name, at) => [markerOf(at), name]));
  let shiki: HighlighterCore | undefined;
  let known: Set<string>;
  const kept = new Map<string, CodeRun<string>[][]>();
  const find = (path: string, code: string): CodeRun<string>[][] => {
    if (code.length > MAX_LENGTH) return plainLines(code);
    // Not before the first file, because it takes long.
    if (!shiki) {
      if (!isPrecompiled(languages)) throw new Error('Import the languages from "@shikijs/langs-precompiled", not from "@shikijs/langs"');
      shiki = createHighlighterCoreSync({ themes: [themeOf(scopes, plain)], langs: languages as any, engine: createJavaScriptRawEngine() });
      known = new Set(shiki.getLoadedLanguages());
    }
    const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
    const lang = [getFiletypeFromFileName(path), extension].find((name) => known.has(name));
    if (!lang) return plainLines(code);
    return shiki.codeToTokensBase(code, { lang: lang as any, theme: "doomed", tokenizeMaxLineLength: MAX_LINE_LENGTH }).map((tokens) => {
      const runs: CodeRun<string>[] = [];
      for (const { content, color } of tokens) {
        const name = nameOf.get(color ?? "");
        const last = runs.at(-1);
        if (last && last.color === name) last.text += content;
        else runs.push(name ? { text: content, color: name } : { text: content });
      }
      return runs;
    });
  };
  return {
    lines(path, code) {
      const key = `${path}\n${code}`;
      const lines = kept.get(key) ?? find(path, code);
      // The one that was used last goes last, and the first one goes away.
      kept.delete(key);
      kept.set(key, lines);
      if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
      return lines;
    },
  };
}
