import { feature, flag, lerp, list, number, record, Sound, Stack, text } from "doomed";
import { Home } from "./components/home";
import { Lesson } from "./components/lesson";
import { CHAPTERS, sectionsOf } from "./lessons";
import { lengthOf } from "./player/layout";
import { frameOf, isLast, isTall, type Room, scrollFor } from "./player/page";
import { fade, spring } from "./stage/motion";
import { VOICE } from "./voice";
import chime from "./voice/chime.mp3";
import click from "./voice/click.mp3";

const SOURCE = "https://github.com/builtbyfriends/doomed";
const HOME = -1;
const SPEEDS = [1, 1.25, 1.5, 2, 0.75];
/** How long the column takes to go to another section. */
const GLIDE = 900;

interface Player {
  chapter: number;
  section: number;
  before: number;
  at: number;
  isPlaying: boolean;
  speed: number;
  done: readonly string[];
  since: number;
  sincePlay: number;
  scroll: number;
  scrollFrom: number;
  clicks: number;
  chimes: number;
  room: Room;
  last: number;
}

const sectionOf = (s: Player) => sectionsOf(s.chapter)[s.section]!;
const isOver = (s: Player) => s.chapter !== HOME && s.at >= lengthOf(sectionOf(s));

function goTo(s: Player, chapter: number, section: number, isPlaying: boolean): void {
  Object.assign(s, { before: s.chapter === chapter ? s.section : section, chapter, section, at: 0, isPlaying, since: 0, sincePlay: 0, scrollFrom: s.scroll });
}

function setPlaying(s: Player, isPlaying: boolean): void {
  s.isPlaying = isPlaying;
  s.sincePlay = 0;
  s.clicks++;
}

/** What Space does: it starts, stops, or goes on to the next section. */
function goOn(s: Player): void {
  if (s.chapter === HOME) {
    const next = CHAPTERS.findIndex((_, i) => sectionsOf(i).some(({ id }) => !s.done.includes(id)));
    goTo(s, Math.max(0, next), 0, false);
    s.scroll = s.scrollFrom = 0;
  } else if (!isOver(s)) setPlaying(s, !s.isPlaying);
  else if (!isLast(s.chapter, s.section)) goTo(s, s.chapter, s.section + 1, true);
  else if (s.chapter < CHAPTERS.length - 1) {
    goTo(s, s.chapter + 1, 0, true);
    s.scroll = s.scrollFrom = 0;
  } else s.chapter = HOME;
}

export const Lessons = feature("lessons", {
  state: {
    chapter: number(HOME),
    section: number(0),
    before: number(0),
    /** Milliseconds in the voice of the section. Everything on the page follows from it. */
    at: number(0),
    isPlaying: flag(),
    speed: number(1),
    /** Ids of the sections that people heard to the end. */
    done: list(text()),
    since: number(0),
    sincePlay: number(0),
    scroll: number(0),
    scrollFrom: number(0),
    clicks: number(0),
    chimes: number(0),
    room: record({ width: number(1200), height: number(800) }),
    last: number(0),
  },
  actions: {
    open: {
      input: { chapter: number() },
      run: (s, { chapter }) => {
        goTo(s, Math.max(0, Math.min(CHAPTERS.length - 1, Math.round(chapter))), 0, false);
        s.scroll = s.scrollFrom = 0;
      },
    },
    leave: {
      run: (s) => {
        s.chapter = HOME;
        s.isPlaying = false;
        s.since = 0;
      },
    },
    goOn: { run: goOn },
    /** The section that people are in starts or stops, and another one starts. */
    pick: {
      input: { section: number() },
      run: (s, { section }) => {
        const index = Math.max(0, Math.min(sectionsOf(s.chapter).length - 1, Math.round(section)));
        if (s.chapter === HOME) return;
        if (index !== s.section) goTo(s, s.chapter, index, true);
        else if (isOver(s)) goTo(s, s.chapter, index, true);
        else setPlaying(s, !s.isPlaying);
      },
    },
    move: {
      input: { by: number() },
      run: (s, { by }) => {
        const next = s.section + Math.sign(by);
        if (s.chapter !== HOME && next >= 0 && next < sectionsOf(s.chapter).length) goTo(s, s.chapter, next, s.isPlaying || isOver(s));
      },
    },
    restart: {
      run: (s) => {
        if (s.chapter !== HOME) goTo(s, s.chapter, s.section, true);
      },
    },
    seek: {
      input: { by: number() },
      run: (s, { by }) => {
        if (s.chapter !== HOME) s.at = Math.max(0, Math.min(lengthOf(sectionOf(s)), s.at + by));
      },
    },
    faster: {
      run: (s) => {
        s.speed = SPEEDS[(SPEEDS.indexOf(s.speed) + 1) % SPEEDS.length]!;
      },
    },
    source: { run: (_s, _input, { ui }) => ui.openUrl(SOURCE) },
    scrolled: {
      input: { top: number() },
      run: (s, { top }) => {
        if (s.since >= GLIDE) s.scroll = top;
      },
    },
    resize: {
      input: { width: number(), height: number() },
      run: (s, room) => {
        s.room = room;
        // The same section stays in the middle.
        if (s.chapter !== HOME && s.since >= GLIDE) s.scroll = scrollFor(s.chapter, s.section, frameOf(room));
      },
    },
  },
  timers: {
    tick: {
      every: (s) => (s.chapter === HOME || s.isPlaying || s.since < 1500 || s.sincePlay < 600 || s.at === 0 || isOver(s) ? "frame" : null),
      run: (s, { now }) => {
        // After a pause of the page, it goes on from where it was.
        const passed = Math.max(0, Math.min(100, now - s.last));
        s.last = now;
        s.since += passed;
        s.sincePlay += passed;
        if (s.chapter === HOME) return;
        if (s.since < GLIDE + 200) s.scroll = Math.round(lerp(s.scrollFrom, scrollFor(s.chapter, s.section, frameOf(s.room)), spring(s.since, 600)));
        if (!s.isPlaying) return;
        const [length, frame] = [lengthOf(sectionOf(s)), frameOf(s.room)];
        if (s.since >= GLIDE + 200 && isTall(sectionOf(s), frame)) s.scroll = lerp(s.scroll, scrollFor(s.chapter, s.section, frame, s.at), Math.min(1, passed / 300));
        s.at = Math.min(length, s.at + passed * s.speed);
        if (s.at < length) return;
        s.isPlaying = false;
        s.sincePlay = 0;
        s.chimes++;
        const { id } = sectionOf(s);
        if (!s.done.includes(id)) s.done = [...s.done, id];
      },
    },
  },
  shortcuts: {
    space: (_, a) => a.goOn(),
    r: (_, a) => a.restart(),
    arrowup: (_, a) => a.move({ by: -1 }),
    arrowdown: (_, a) => a.move({ by: 1 }),
    arrowleft: (_, a) => a.seek({ by: -2500 }),
    arrowright: (_, a) => a.seek({ by: 2500 }),
    escape: (_, a) => a.leave(),
  },
  checks: {
    "There is always a section": (s) => s.chapter === HOME || sectionsOf(s.chapter)[s.section] !== undefined,
    "Nothing plays on the first page": (s) => s.chapter !== HOME || !s.isPlaying,
  },
  view: (s, a) => {
    const section = s.chapter === HOME ? undefined : sectionOf(s);
    const prompt = isOver(s) ? (isLast(s.chapter, s.section) && s.chapter === CHAPTERS.length - 1 ? "go home" : "continue") : s.at === 0 && !s.isPlaying ? "begin" : undefined;
    return (
      <Stack gap="none" height="fill" align="center" onSize={(room) => a.resize(room)}>
        {section ? (
          <Lesson
            room={s.room}
            chapter={s.chapter}
            section={s.section}
            before={s.before}
            frame={frameOf(s.room)}
            reading={{ at: s.at, active: lerp(s.before === s.section ? 1 : 0.3, 1, fade(s.since, 0)), playing: s.isPlaying ? fade(s.sincePlay, 0) : 1 - fade(s.sincePlay, 0) }}
            since={s.since}
            scroll={s.scroll}
            prompt={prompt === undefined ? undefined : { text: prompt, time: Math.min(s.since, s.sincePlay) }}
            done={s.done}
            isPlaying={s.isPlaying}
            speed={s.speed}
            onHome={() => a.leave()}
            onRestart={() => a.restart()}
            onToggle={() => a.goOn()}
            onSpeed={() => a.faster()}
            onSource={() => a.source()}
            onSection={(index) => a.pick({ section: index })}
            onScroll={(top) => a.scrolled({ top })}
            onPrompt={() => a.goOn()}
          />
        ) : (
          <Home room={s.room} time={s.since} done={s.done} onOpen={(chapter) => a.open({ chapter })} onSource={() => a.source()} />
        )}
        {section && <Sound key={section.id} src={VOICE[section.id]!} playing={s.isPlaying} at={s.at / 1000} rate={s.speed} />}
        {s.clicks > 0 && <Sound key={`click-${s.clicks}`} src={click} playing volume={0.5} />}
        {s.chimes > 0 && <Sound key={`chime-${s.chimes}`} src={chime} playing volume={0.5} />}
      </Stack>
    );
  },
});
