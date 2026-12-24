import { MEET } from "./meet";
import { TIME } from "./time";
import { TOGETHER } from "./together";
import type { Chapter, Section } from "./types";
import { UPDATES } from "./updates";

export const CHAPTERS: readonly Chapter[] = [MEET, UPDATES, TIME, TOGETHER];

export const sectionsOf = (chapter: number): readonly Section[] => CHAPTERS[chapter]?.groups.flatMap((group) => group.sections) ?? [];
