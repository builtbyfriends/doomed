// Finds typed letters in a name. "sao" finds "São Paulo".
export type MatchMode = "fuzzy" | "startsWith" | "contains";

const plain = (text: string) => [...text].map((char) => char.normalize("NFD")[0]!.toLowerCase()).join("");

/** The places of the letters that match, or nothing. */
export function matchLetters(name: string, query: string, mode: MatchMode): number[] | undefined {
  const [text, typed] = [plain(name), plain(query.trim())];
  const at = text.indexOf(typed);
  const run = (from: number) => Array.from(typed, (_, i) => from + i);
  if (mode === "startsWith") return at === 0 ? run(0) : undefined;
  if (at >= 0) return run(at);
  if (mode === "contains") return;
  const found: number[] = [];
  for (const char of typed) {
    const next = text.indexOf(char, (found.at(-1) ?? -1) + 1);
    if (next < 0) return;
    found.push(next);
  }
  return found;
}
/** From 0 to 1. Letters next to each other, and at the start, count more. */
export function matchScore(name: string, found: readonly number[]): number {
  if (!found.length) return 0;
  const spread = found.at(-1)! - found[0]! + 1;
  return (found.length / spread) * 0.6 + (found[0] === 0 ? 0.25 : 0) + (found.length / name.length) * 0.15;
}
/** The name in pieces, for showing what matched. */
export function matchPieces(name: string, found: readonly number[]): { text: string; hit: boolean }[] {
  const out: { text: string; hit: boolean }[] = [];
  [...name].forEach((char, i) => {
    const hit = found.includes(i);
    if (out.at(-1)?.hit === hit) out.at(-1)!.text += char;
    else out.push({ text: char, hit });
  });
  return out;
}
