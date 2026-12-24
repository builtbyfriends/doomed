export interface Part {
  text: string;
  code?: boolean;
  strong?: boolean;
}

/** What is between two spaces. Code can have spaces in it. */
export interface Word {
  parts: Part[];
  /** What the voice says. */
  spoken: string;
}

const WORD = /(?:`[^`]*`|[^\s`])+/g;

function wordOf(source: string, isStrong: boolean): Word {
  const word: Word = { parts: [], spoken: "" };
  for (const piece of source.split(/(`[^`]*`)/)) {
    if (!piece) continue;
    if (piece.startsWith("`")) {
      const [text = "", spoken = text] = piece.slice(1, -1).split("|");
      word.parts.push({ text, code: true });
      word.spoken += spoken;
    } else {
      word.parts.push({ text: piece, ...(isStrong && { strong: true }) });
      word.spoken += piece;
    }
  }
  return word;
}

/** The words of each paragraph. */
export const paragraphsOf = (text: string): Word[][] =>
  text
    .trim()
    .split(/\n\s*\n/)
    .map((paragraph) =>
      // *Two words* are strong one by one.
      [...paragraph.replace(/\*([^*]+)\*/g, (_, strong: string) => strong.replace(/\S+/g, "*$&")).matchAll(WORD)].map(([source]) =>
        wordOf(source.replace(/^\*/, ""), source.startsWith("*")),
      ),
    );

export const textOf = (word: Word) => word.parts.map((part) => part.text).join("");

/** How a cue names a word: without what comes before and after it. */
export const nameOf = (word: Word) =>
  textOf(word)
    .toLowerCase()
    .replace(/^["'(]+|[.,:;!?"')]+$/g, "");
