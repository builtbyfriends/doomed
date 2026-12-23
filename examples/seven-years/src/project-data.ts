// Exact fixture content from Seven Years `stories/5-screens/01-ProjectChat.stories.tsx` and `project.tsx`.
import type { Signal } from "doomed";

export type CardStatus = "needs" | "working" | "queued" | "done";

export interface BotRef {
  name: string;
  color: Signal;
}

export interface ProjectCard {
  id: string;
  title: string;
  status: CardStatus;
  diff?: { added: number; removed: number };
  meta?: string[];
  bot?: BotRef;
  children?: readonly ProjectCard[];
}

export interface PullRequestItem {
  id: string;
  number: number;
  title: string;
  cardId: string;
  added: number;
  removed: number;
  bot: BotRef;
  state: "Needs you" | "Working" | "Draft";
}

export interface LibraryDoc {
  id: string;
  title: string;
  tag: string;
  updated: string;
  summary: string;
}

export const BOTS = {
  scout: { name: "Scout", color: "info" as Signal },
  pixel: { name: "Pixel", color: "accent" as Signal },
  juno: { name: "Juno", color: "warning" as Signal },
  ledger: { name: "Ledger", color: "success" as Signal },
} as const;

export const INITIAL_CARDS: readonly ProjectCard[] = [
  {
    id: "LP-14",
    title: "Merge the deep link fix into main",
    status: "needs",
    diff: { added: 24, removed: 5 },
    bot: BOTS.scout,
  },
  {
    id: "LP-9",
    title: "Pick an empty state for the board",
    status: "needs",
    meta: ["3 options"],
    bot: BOTS.pixel,
  },
  {
    id: "LP-1",
    title: "Ship the habit streaks",
    status: "working",
    meta: ["8 of 13", "Spec"],
    children: [
      {
        id: "LP-12",
        title: "Keep cards open after reload",
        status: "working",
        meta: ["PR #214"],
        bot: BOTS.scout,
      },
      {
        id: "LP-15",
        title: "Streak reminder at 8 PM",
        status: "working",
        bot: BOTS.juno,
      },
      {
        id: "LP-16",
        title: "Weekly streak summary email",
        status: "queued",
      },
    ],
  },
  {
    id: "LP-7",
    title: "Import habits from a CSV",
    status: "queued",
    bot: BOTS.ledger,
  },
  {
    id: "LP-11",
    title: "Board keyboard shortcuts",
    status: "queued",
  },
];

export const DONE_CARDS: readonly ProjectCard[] = [
  { id: "LP-13", title: "Streak counter on the habit row", status: "done", bot: BOTS.scout },
  { id: "LP-10", title: "Habit check-in haptic feedback", status: "done", bot: BOTS.pixel },
  { id: "LP-8", title: "Timezone-safe streak rollover at midnight", status: "done", bot: BOTS.juno },
  { id: "LP-6", title: "Archive completed habits without losing history", status: "done", bot: BOTS.ledger },
  { id: "LP-5", title: "Streak milestone badge tokens", status: "done", bot: BOTS.pixel },
  { id: "LP-4", title: "Daily check-in optimistic sync", status: "done", bot: BOTS.scout },
  { id: "LP-3", title: "Empty week calendar grid", status: "done", bot: BOTS.pixel },
  { id: "LP-2", title: "Habit data model & migrations", status: "done", bot: BOTS.ledger },
  { id: "LP-0", title: "Launch Pad workspace scaffolding", status: "done", bot: BOTS.juno },
];

export const PULL_REQUESTS: readonly PullRequestItem[] = [
  {
    id: "pr-214",
    number: 214,
    title: "Fix the deep link on reload",
    cardId: "LP-14",
    added: 24,
    removed: 5,
    bot: BOTS.scout,
    state: "Needs you",
  },
  {
    id: "pr-216",
    number: 216,
    title: "Board empty state options",
    cardId: "LP-9",
    added: 112,
    removed: 18,
    bot: BOTS.pixel,
    state: "Working",
  },
  {
    id: "pr-217",
    number: 217,
    title: "Streak reminder at 8 PM",
    cardId: "LP-15",
    added: 41,
    removed: 2,
    bot: BOTS.juno,
    state: "Draft",
  },
];

export const LIBRARY_DOCS: readonly LibraryDoc[] = [
  {
    id: "spec-streaks",
    title: "Habit streaks spec",
    tag: "Spec",
    updated: "Updated 2h ago",
    summary: "Daily check-in rules, grace days, 8 PM local reminders, and weekly digest format.",
  },
  {
    id: "doc-deeplinks",
    title: "Card deep links & reload state",
    tag: "Notes",
    updated: "Updated yesterday",
    summary: "Keep open cards synchronized across desktop deep links, web URLs, and full reload.",
  },
  {
    id: "doc-empty-states",
    title: "Board empty state directions",
    tag: "Design",
    updated: "Updated 12m ago",
    summary: "Three low-noise options prepared by Pixel for first-run Launch Pad boards.",
  },
];

export const EMPTY_STATE_OPTIONS = [
  { id: "quiet", title: "Option 1 · Quiet prompt", detail: "Minimal single line with a quick-add card action." },
  { id: "starter", title: "Option 2 · Starter template", detail: "Short guide with one accent button to seed 3 cards." },
  { id: "bot", title: "Option 3 · Ask Launch Pad", detail: "Inline bot suggestion box to break down your first goal." },
] as const;
