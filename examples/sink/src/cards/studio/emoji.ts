// The emoji of the picker, and the search in them.
export type Emoji = readonly [picture: string, name: string, words: string];

export const EMOJI: readonly Emoji[] = [
  ["😀", "grinning face", "smile happy"],
  ["😂", "face with tears of joy", "laugh lol"],
  ["🥹", "face holding back tears", "grateful touched"],
  ["😍", "smiling face with heart eyes", "love crush"],
  ["😎", "smiling face with sunglasses", "cool"],
  ["🤔", "thinking face", "hmm wonder"],
  ["🫡", "saluting face", "yes sir ok"],
  ["😴", "sleeping face", "tired zzz"],
  ["🥳", "partying face", "party celebrate birthday"],
  ["😭", "loudly crying face", "sad sob"],
  ["😤", "face with steam from nose", "proud determined"],
  ["🤯", "exploding head", "mind blown shocked"],
  ["👍", "thumbs up", "yes approve like"],
  ["👎", "thumbs down", "no dislike"],
  ["👏", "clapping hands", "applause bravo"],
  ["🙌", "raising hands", "hooray celebrate"],
  ["🙏", "folded hands", "please thanks"],
  ["💪", "flexed biceps", "strong"],
  ["👀", "eyes", "look see watching"],
  ["🫶", "heart hands", "love thanks"],
  ["❤️", "red heart", "love"],
  ["🔥", "fire", "hot lit"],
  ["⭐", "star", "favorite"],
  ["🎉", "party popper", "celebrate tada party"],
  ["🚀", "rocket", "ship launch fast"],
  ["✅", "check mark button", "done yes complete"],
  ["❌", "cross mark", "no wrong"],
  ["💯", "hundred points", "perfect score"],
  ["💡", "light bulb", "idea"],
  ["🐛", "bug", "insect issue"],
  ["🧪", "test tube", "experiment test"],
  ["📌", "pushpin", "pin important"],
  ["⏰", "alarm clock", "time late reminder"],
  ["☕", "hot beverage", "coffee tea"],
  ["🍕", "pizza", "food"],
  ["🌮", "taco", "food"],
  ["🍩", "doughnut", "donut food sweet"],
  ["🐶", "dog face", "puppy pet"],
  ["🐱", "cat face", "kitten pet"],
  ["🌈", "rainbow", "pride colors"],
  ["☀️", "sun", "sunny weather"],
  ["🌧️", "cloud with rain", "rain weather"],
  ["🌊", "water wave", "ocean sea"],
  ["🌱", "seedling", "plant grow new"],
  ["🎯", "bullseye", "target goal"],
  ["🏆", "trophy", "win award"],
];

/** Only shows up if someone searches for it. */
export const HIDDEN: Emoji = ["▲", "vercel", "triangle deploy ship"];

/** How well the letters of `query` appear in `text`, in order: 0 is not at all. */
export function fuzzyScore(text: string, query: string): number {
  const [hay, needle] = [text.toLowerCase(), query.trim().toLowerCase()];
  if (!needle) return 1;
  const whole = hay.indexOf(needle);
  if (whole >= 0) return whole === 0 || hay[whole - 1] === " " ? 3 : 2;
  let at = -1;
  let gaps = 0;
  for (const letter of needle) {
    const next = hay.indexOf(letter, at + 1);
    if (next < 0) return 0;
    if (at >= 0) gaps += next - at - 1;
    at = next;
  }
  return gaps <= needle.length ? 1 / (1 + gaps) : 0;
}

export function findEmoji(query: string): readonly Emoji[] {
  const typed = query.trim().toLowerCase();
  if (!typed) return EMOJI;
  const hidden = typed.length >= 3 && `${HIDDEN[1]} ${HIDDEN[2]}`.split(" ").some((word) => word.startsWith(typed));
  return [...(hidden ? [HIDDEN] : []), ...EMOJI]
    .map((entry) => ({ entry, score: Math.max(fuzzyScore(entry[1], query), fuzzyScore(entry[2], query) * 0.9) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ entry }) => entry);
}
