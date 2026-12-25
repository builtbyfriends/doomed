// What an agent changes in how the screen looks, without changing the app: the style of an element, and a ring around it.
import type { Area, Line } from "@doomed/window";
import type { Element } from "../feature";
import { lastingName, locate, peersOf, type Name } from "../screen";
import { mix, signalNames, spaceNames, surfaceToneNames, textSizeNames, type Look } from "@doomed/protocol/tokens";

export interface Style extends Name {
  props: Record<string, string>;
}

const SIGNALS = [...signalNames];

/** What a style can have. The values are the names of design values, as in an app's code. */
const STYLES: Record<string, Record<string, string[]>> = {
  Text: { color: ["text", "muted", ...SIGNALS], size: textSizeNames },
  Press: { color: SIGNALS },
  Surface: { color: [...surfaceToneNames, ...SIGNALS] },
  Stack: { gap: spaceNames, direction: ["row", "column"] },
};

const FLASH_MS = 1_400;
const PULSES = 2;
const RING = 3;
const GAP = 3;
/** Each strength is another color, and the window remembers colors. */
const STRENGTHS = 16;
const FRAME_MS = 1000 / 60;

export class Marks {
  private readonly styles: Style[];
  private rings: { name: Name; path?: Element[]; place: number; peers: number; start: number; area?: Area; follows: boolean }[] = [];
  private timer: Timer | undefined;

  constructor(
    private readonly changed: () => void,
    styles: Style[] = [],
  ) {
    this.styles = styles;
  }

  /** What an update keeps. */
  get state(): Style[] {
    return this.styles;
  }

  /** `none` takes the style away. */
  style(elements: Element[], element: Element, values: string[]): void {
    const allowed = STYLES[element.type];
    if (!allowed) throw new Error(`The look of ${element.type} is fixed. These have styles: ${Object.keys(STYLES).join(", ")}`);
    const options = Object.entries(allowed).map(([name, values]) => `${name}=${values.join("|")}`).join(", ");
    const props = values[0] === "none" ? {} : Object.fromEntries(values.map((value) => value.split("=") as [string, string]));
    for (const [name, value] of Object.entries(props)) {
      if (!allowed[name]?.includes(value)) throw new Error(`${name}=${value} isn't a style of ${element.type}. Styles: ${options}, or none`);
    }
    const name = lastingName(elements, element);
    const index = this.styles.findIndex((style) => isSame(style, name));
    const before = index === -1 ? {} : this.styles.splice(index, 1)[0]!.props;
    if (Object.keys(props).length > 0) this.styles.push({ ...name, props: { ...before, ...props } });
  }

  /** The screen with the styles. Everything that has none is the same object. */
  apply(elements: Element[]): Element[] {
    const own = new Map<Element, Record<string, string>>();
    const around = new Set<Element>();
    locate(elements, this.styles).forEach((path, index) => {
      if (!path) return;
      own.set(path.at(-1)!, this.styles[index]!.props);
      for (const element of path) around.add(element);
    });
    const styled = (elements: Element[]): Element[] =>
      elements.map((element) => {
        if (!around.has(element)) return element;
        const children = element.props.children && { children: styled(element.props.children) };
        // Not a copy, because the app can still give the element other functions.
        return { ...element, style: own.get(element), props: Object.assign(Object.create(element.props), children, own.get(element)) };
      });
    return around.size > 0 ? styled(elements) : elements;
  }

  /** Shows a ring around an element, for a moment. One that follows the agent replaces the last one that did. */
  flash(elements: Element[], element: Element, follows: boolean): void {
    const name = lastingName(elements, element);
    this.rings = this.rings.filter((ring) => !isSame(ring.name, name) && !(follows && ring.follows));
    const peers = peersOf(elements, name);
    this.rings.push({ name, path: locate(elements, [name])[0], place: peers.findIndex((path) => path.at(-1) === element), peers: peers.length, start: performance.now(), follows });
    this.timer ??= setInterval(() => {
      if (this.rings.length === 0) this.close();
      this.changed();
    }, FRAME_MS);
  }

  /** The screen has other elements now. */
  update(elements: Element[]): void {
    // An element that is gone keeps its ring where it was, because pressing a button can remove it.
    const paths = locate(elements, this.rings.map(({ name }) => name));
    for (const [index, ring] of this.rings.entries()) {
      ring.path = paths[index];
      if (ring.path) continue;
      // Pressing a button can also change its label. Then as many are in the group as before.
      const peers = peersOf(elements, ring.name);
      if (peers.length === ring.peers) ring.path = peers[ring.place];
    }
  }

  shapes(areaOf: (path: Element[]) => Area, { color, radius }: Look): Line[] {
    const now = performance.now();
    this.rings = this.rings.filter(({ start }) => now - start < FLASH_MS);
    return this.rings.flatMap((ring) => {
      if (ring.path) ring.area = areaOf(ring.path);
      const time = (now - ring.start) / FLASH_MS;
      // Starts at full strength, so that it's there at once.
      const strength = Math.round(((1 + Math.cos(time * PULSES * 2 * Math.PI)) / 2) * (1 - time) * STRENGTHS) / STRENGTHS;
      return ring.area && strength > 0 ? outline(ring.area, mix(color.background, color.agent, strength), radius.md) : [];
    });
  }

  close(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }
}

const CORNER_POINTS = 5;

/** A ring with round corners, a little outside of an area. */
function outline(area: Area, ink: number, corner: number): Line {
  const around = GAP + RING / 2;
  const [width, height] = [area.width + 2 * around, area.height + 2 * around];
  const centers = [[width - corner, corner], [width - corner, height - corner], [corner, height - corner], [corner, corner]] as const;
  const points = centers.flatMap(([x, y], side) =>
    Array.from({ length: CORNER_POINTS }, (_, index) => (side - 1 + index / (CORNER_POINTS - 1)) * (Math.PI / 2)).flatMap((angle) => [
      x + Math.cos(angle) * corner + RING / 2,
      y + Math.sin(angle) * corner + RING / 2,
    ]),
  );
  points.push(points[0]!, points[1]!);
  return { x: area.x - around - RING / 2, y: area.y - around - RING / 2, width: width + RING, height: height + RING, points, stroke: RING, color: ink };
}

const isSame = (a: Name, b: Name) => a.type === b.type && a.name === b.name && a.within === b.within && a.nth === b.nth;
