// The rules on how an app looks: no empty elements to hold things apart, and tokens instead of copied pixels and colors.
import { codeColorNames, lookOf, spaceNames, type Design, type SpaceName } from "@doomed/protocol/tokens";
import type { Token } from "../rules";

export interface LookProblem {
  line: number;
  correction: string;
  /** The component that is only this spacer. */
  component?: string;
  /** Its sizes in pixels, if they are numbers in the code. */
  sizes: number[];
}

export type CopiedSpace = Pick<LookProblem, "line" | "correction">;

interface Tag {
  name: string;
  line: number;
  /** The index of its `<`, and of the first token after it and its content. */
  start: number;
  end: number;
  props: Map<string, Token[]>;
  hasSpread: boolean;
  /** What is between its tags, up to the first other element. */
  isEmpty: boolean;
}

const EMPTY_STACK = "An empty `Stack` only takes up space. Put what comes after it in `end`, or use `spread` or `justify`.";
const EMPTY_CANVAS = "An empty `Canvas` only takes up space. Use `gap` or `padding` on what is around it, `minHeight` for the height of a row, or `end` to move something to the other side.";
const EMPTY_TEXT = "An empty `Text` only takes up space. Use `gap` or `padding` on what is around it, or `minHeight` for the height of a row.";

/** What a `Stack` can have that makes it more than empty space. A size is not one of them. */
const ONLY_SIZE = new Set(["key", "gap", "padding", "align", "width", "maxWidth", "minHeight", "height", "justify", "direction", "tile", "indent", "divided", "spread", "label"]);
/** The parts of a sentence that show also without letters. */
const SHOWS_WITHOUT_TEXT = ["bar", "mark"];

const isBlank = (tokens: Token[]) => tokens.length === 0 || (tokens.length === 3 && tokens[0]!.value === "{" && tokens[1]!.kind === "string" && !tokens[1]!.value.trim() && tokens[2]!.value === "}");
const isWord = (value: Token[] | undefined, word: string) => value?.length === 1 && value[0]!.kind === "string" && value[0]!.value.trim() === word;

/** Skips from an opening bracket to the token after the one that closes it. */
function afterBracket(tokens: Token[], start: number): number {
  let depth = 0;
  for (let at = start; at < tokens.length; at++) {
    const { kind, value } = tokens[at]!;
    if (kind !== "punct") continue;
    if (value === "{") depth++;
    else if (value === "}" && --depth === 0) return at + 1;
  }
  return tokens.length;
}

/** Reads the element that starts at a `<`, or nothing if it isn't one. */
function tagAt(tokens: Token[], start: number): Tag | undefined {
  const name = tokens[start + 1];
  if (tokens[start]?.value !== "<" || tokens[start]!.kind !== "punct" || name?.kind !== "ident") return undefined;
  const props = new Map<string, Token[]>();
  let hasSpread = false;
  let at = start + 2;
  while (at < tokens.length) {
    const token = tokens[at]!;
    if (token.kind === "ident") {
      if (tokens[at + 1]?.value !== "=") {
        props.set(token.value, []);
        at++;
        continue;
      }
      const value = tokens[at + 2];
      const end = value?.kind === "string" ? at + 3 : value?.value === "{" ? afterBracket(tokens, at + 2) : undefined;
      if (end === undefined) return undefined;
      props.set(token.value, value!.kind === "string" ? [value!] : tokens.slice(at + 3, end - 1));
      at = end;
    } else if (token.value === "{") {
      hasSpread = true;
      at = afterBracket(tokens, at);
    } else break;
  }
  const tag = { name: name.value, line: tokens[start]!.line, start, props, hasSpread };
  if (tokens[at]?.value === "/" && tokens[at + 1]?.value === ">") return { ...tag, end: at + 2, isEmpty: true };
  if (tokens[at]?.value !== ">") return undefined;
  const inside = at + 1;
  let close = inside;
  while (close < tokens.length && !(tokens[close]!.kind === "punct" && tokens[close]!.value === "<")) close++;
  const isClosed = tokens[close + 1]?.value === "/" && tokens[close + 2]?.value === name.value;
  return { ...tag, end: close + 4, isEmpty: isClosed && isBlank(tokens.slice(inside, close)) };
}

function whySpacer({ name, props, hasSpread, isEmpty }: Tag): string | undefined {
  if (!isEmpty || hasSpread || props.has("children")) return undefined;
  if (name === "Stack") return [...props.keys()].every((prop) => ONLY_SIZE.has(prop)) ? EMPTY_STACK : undefined;
  if (name === "Text") return SHOWS_WITHOUT_TEXT.some((prop) => props.has(prop)) ? undefined : EMPTY_TEXT;
  if (name !== "Canvas" || [...props.keys()].some((prop) => /^on[A-Z]/.test(prop))) return undefined;
  const hasNoShapes = props.get("shapes")?.map(({ value }) => value).join("") === "[]";
  // Without `plain`, a drawing has a box around it, also when it's empty.
  return hasNoShapes && (props.has("plain") || isWord(props.get("label"), "")) ? EMPTY_CANVAS : undefined;
}

/** The sizes that matter: one of 1 pixel is only there because a drawing must have one. */
const sizesOf = ({ props }: Tag) =>
  ["width", "height", "minHeight"].flatMap((prop) => {
    const value = props.get(prop);
    const size = value?.length === 1 && value[0]!.kind === "number" ? Number(value[0]!.value) : 0;
    return size > 1 ? [size] : [];
  });

/** Which token has each size, such as `8 px is "sm"`. */
export function sizeAdvice(sizes: number[], design?: Design): string {
  const { space } = lookOf(design);
  const names = (spaceNames as SpaceName[]).filter((name) => sizes.includes(space[name])).map((name) => `${space[name]} px is "${name}"`);
  return names.length ? ` As \`gap\` or \`padding\`, ${names.join(", ")}.` : "";
}

/** The component that gives back only the element at `start`. */
function componentOf(tokens: Token[], start: number): string | undefined {
  let at = start - 1;
  while (tokens[at]?.value === "(") at--;
  const isBody = (tokens[at]?.value === ">" && tokens[at - 1]?.value === "=") || tokens[at]?.value === "return";
  if (!isBody) return undefined;
  for (; at > 0; at--) {
    const keyword = tokens[at - 1]!;
    if (keyword.kind !== "ident" || (keyword.value !== "const" && keyword.value !== "function")) continue;
    const { value } = tokens[at]!;
    return /^[A-Z]/.test(value) ? value : undefined;
  }
  return undefined;
}

/** Elements that show nothing and only hold others apart. */
export function findSpacers(tokens: Token[]): LookProblem[] {
  return tokens.flatMap((_, start) => {
    const tag = tagAt(tokens, start);
    const correction = tag && whySpacer(tag);
    if (!correction) return [];
    const component = componentOf(tokens, start);
    return [{ line: tag.line, correction, sizes: sizesOf(tag), ...(component && { component }) }];
  });
}

/** Each place that has `<Name`, with the sizes that it gives. */
export function usesOf(name: string, tokens: Token[]): { line: number; sizes: number[] }[] {
  return tokens.flatMap((token, at) => {
    if (token.value !== "<" || token.kind !== "punct" || tokens[at + 1]?.value !== name || tokens[at + 1]!.kind !== "ident") return [];
    const tag = tagAt(tokens, at);
    return [{ line: token.line, sizes: tag ? sizesOf(tag) : [] }];
  });
}

/** `gap` and `padding` with a number that the app has a token for. */
export function findCopiedSpace(tokens: Token[], design?: Design): CopiedSpace[] {
  const { space } = lookOf(design);
  const nameOf = (token: Token | undefined): "none" | SpaceName | undefined => {
    if (token?.kind !== "number") return undefined;
    return Number(token.value) === 0 ? "none" : (spaceNames as SpaceName[]).find((name) => space[name] === Number(token.value));
  };
  return tokens.flatMap((token, at) => {
    if (token.kind !== "ident" || (token.value !== "gap" && token.value !== "padding") || tokens[at + 1]?.value !== "=" || tokens[at + 2]?.value !== "{") return [];
    const value = tokens.slice(at + 3, afterBracket(tokens, at + 2) - 1);
    const say = (now: string, better: string) => [{ line: token.line, correction: `Write ${token.value}=${better} instead of ${token.value}={${now}}` }];
    if (value.length === 1) {
      const name = nameOf(value[0]);
      return name ? say(value[0]!.value, `"${name}"`) : [];
    }
    // Such as `{ x: 16, bottom: 6 }`: a name, a colon, a value and a comma for each side.
    if (value[0]?.value !== "{" || value.at(-1)?.value !== "}" || (value.length - 1) % 4 !== 0) return [];
    const parts = Array.from({ length: (value.length - 1) / 4 }, (_, index) => value.slice(1 + index * 4, 4 + index * 4) as [Token, Token, Token]);
    if (parts.some(([side, colon]) => side.kind !== "ident" || colon.value !== ":") || !parts.some(([, , size]) => nameOf(size))) return [];
    const now = (part: Token) => (part.kind === "string" ? `"${part.value}"` : part.value);
    const better = (part: Token) => (nameOf(part) ? `"${nameOf(part)}"` : now(part));
    const write = (show: (part: Token) => string) => `{ ${parts.map(([side, , size]) => `${side.value}: ${show(size)}`).join(", ")} }`;
    return say(write(now), `{${write(better)}}`);
  });
}

const PLAIN = new Set([0x000000, 0xffffff]);

/** Raw colors, without the ones that are the value of a token. */
export function rawColors(tokens: Token[]): { rgb: number; line: number }[] {
  return tokens.flatMap(({ kind, value, line }, at) => {
    if (kind !== "number" || !/^0x[\da-f]{6}$/i.test(value) || PLAIN.has(Number(value))) return [];
    const isToken = tokens[at - 1]?.value === ":" && (tokens[at - 2]?.value === "light" || tokens[at - 2]?.value === "dark");
    return isToken ? [] : [{ rgb: Number(value), line }];
  });
}

/** Says which token to use instead of a color. */
export function colorAdvice(rgb: number, design: Design = {}): string {
  const themes = design.theme === "light" || design.theme === "dark" ? [design.theme] : (["light", "dark"] as const);
  const looks = themes.map((theme) => lookOf({ ...design, theme }, theme === "dark").color as Record<string, number>);
  const name = Object.keys(design.color ?? {}).find((key) => !(codeColorNames as readonly string[]).includes(key) && looks.every((color) => color[key] === rgb));
  return name
    ? `Use "${name}", which has this color, or make an own color with \`defineColor\` if it must stay the same in each palette`
    : "Make it a color of the app with `defineColor`, for both themes, or use one of the color tokens";
}
