import type { Drawing } from "doomed";
import { appWindow, block, card, line, stateIn, title } from "../components/drawings";
import { flash, popOut, shape, shown, swap, travel } from "../components/motion";
import { type Move, Scene } from "../components/scene";

const APP: [x: number, y: number] = [120, 96];
const SERVER: [x: number, y: number] = [370, 96];
const HEIGHT = 170;

const WORK: Move = { button: "Do some work", time: 500 };
const SHIP = "Ship version 2";

const places = (): Drawing[] => [title(APP[0], 10, "Your app"), title(SERVER[0], 10, "Server"), line([200, 96, 334, 96], "border"), ...card(...SERVER, 72, 72)];
/** The work that someone did, which an update can lose. */
const work = (move: number, t: number) => (move < 0 ? shape("square", ...stateIn(...APP)) : move === 0 ? swap(t, 50, "square", "star", ...stateIn(...APP)) : "star");
const onServer = (move: number, t: number) => (move < 1 ? block(...SERVER, 1) : [...block(...SERVER, 1, 34, move === 1 ? popOut(t, 0) : 0), ...block(...SERVER, 2, 34, shown(move === 1 ? t : 9e3, 250))]);

function onTheWay(t: number, at: number, time: number, size = 34): Drawing[] {
  const place = travel(t, at, time, [SERVER[0] - 40, 96, APP[0] + 82, 96]);
  return place ? block(...place, 2, size) : [];
}

function installer(move: number, t: number): Drawing[] {
  const isOpen = move < 1 || t < 1100;
  return [
    ...places(),
    ...onServer(move, t),
    ...(isOpen
      ? appWindow(...APP, 1, work(move, t), { scale: move === 1 ? shown(t, undefined, 700, 1.05) : 1 })
      : appWindow(...APP, 2, "square", { scale: shown(t, 3100, undefined, 1.05) })),
    ...(move === 1 ? onTheWay(t, 1100, 2000, 60) : []),
  ];
}

/** The app gets the new version by itself, but it can't start it. */
function waiting(move: number, t: number, arrives: number, again: { closes: number; opens: number }): Drawing[] {
  const isNew = move === 2 && t >= again.opens;
  return [
    ...places(),
    ...onServer(move, t),
    ...(isNew
      ? appWindow(...APP, 2, "square", { scale: shown(t, again.opens, undefined, 1.05) })
      : appWindow(...APP, 1, work(move, t), { scale: move === 2 ? shown(t, undefined, again.closes, 1.05) : 1 })),
    ...(move === 1 ? onTheWay(t, 600, arrives - 600) : []),
    ...(move >= 1 && !isNew ? block(APP[0] + 75, APP[1] - 54, 2, 30, move === 1 ? shown(t, arrives) : shown(t, undefined, 100)) : []),
  ];
}

function page(move: number, t: number): Drawing[] {
  const isNew = move === 2 && t >= 1350;
  return [
    ...places(),
    ...onServer(move, t),
    ...appWindow(...APP, isNew ? 2 : 1, isNew ? "square" : work(move, t), { ran: move === 2 ? flash(t, 1100) : 0 }),
    ...(move === 2 ? onTheWay(t, 100, 1000) : []),
  ];
}

export const Installer = () => <Scene id="installer" label="The installer" height={HEIGHT} moves={[WORK, { button: SHIP, time: 3500 }]} draw={installer} />;

export const AutoUpdater = () => (
  <Scene
    id="auto-updater"
    label="The auto-updater"
    height={HEIGHT}
    moves={[WORK, { button: SHIP, time: 2400 }, { button: "Restart", time: 1300 }]}
    draw={(move, t) => waiting(move, t, 2000, { closes: 200, opens: 900 })}
  />
);

export const WebPage = () => <Scene id="web-page" label="The web page" height={HEIGHT} moves={[WORK, { button: SHIP, time: 700 }, { button: "Refresh", time: 1700 }]} draw={page} />;
