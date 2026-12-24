// Prints what the voice has to say, for `record.py`.
import { CHAPTERS } from "../src/lessons";
import { paragraphsOf } from "../src/lessons/words";

const sections = CHAPTERS.flatMap((chapter) => chapter.groups.flatMap((group) => group.sections));
console.log(JSON.stringify(sections.map(({ id, text }) => ({ id, paragraphs: paragraphsOf(text).map((words) => words.map((word) => word.spoken)) }))));
