// Remembers what the components in a view returned, so that only those with other props run again.
import type { Element } from "./feature";

interface Instance {
  props: any;
  elements: Element[];
  /** The last run of the view that used it. */
  usedIn: number;
  /** It called one of its functions to find out what to show. That can be different each time. */
  mustRun: boolean;
}

/** Rows that a filter hides often come back a moment later, so they stay for this many runs of the view. */
const KEPT_RUNS = 20;

/** The components in one view. */
export class Components {
  private readonly instances = new Map<unknown, Map<unknown, Instance>>();
  /** How many without a key there were of each component, because then the order is all there is. */
  private readonly withoutKey = new Map<unknown, number>();
  private run = 0;
  private lastPruned = 0;
  /** How many components are running, one inside the other. */
  private running = 0;

  /** Runs a view. What it didn't use for a while is forgotten. */
  update<T>(view: () => T): T {
    this.run++;
    this.running = 0;
    this.withoutKey.clear();
    const result = view();
    // Skip scanning thousands of cached row instances when nothing can be older than KEPT_RUNS yet.
    if (this.run - this.lastPruned > KEPT_RUNS) {
      let oldest = this.run;
      for (const [component, instances] of this.instances) {
        for (const [key, { usedIn }] of instances) {
          if (usedIn < this.run - KEPT_RUNS) instances.delete(key);
          else if (usedIn < oldest) oldest = usedIn;
        }
        if (instances.size === 0) this.instances.delete(component);
      }
      this.lastPruned = oldest;
    }
    return result;
  }

  /** What a component shows. `make` runs it, and is only called when that can be different from last time. */
  elements(component: unknown, props: any, make: (props: any, before: Element[], by: object) => Element[]): Element[] {
    let instances = this.instances.get(component);
    if (!instances) this.instances.set(component, (instances = new Map()));
    const nth = props.key === undefined ? (this.withoutKey.get(component) ?? 0) : undefined;
    if (nth !== undefined) this.withoutKey.set(component, nth + 1);
    // A number can also be a key.
    const key = nth === undefined ? props.key : `without key ${nth}`;
    const known = instances.get(key);
    // Two with the same key are a mistake, but both show.
    if (known?.usedIn === this.run) return make(props, [], {});
    if (known && !known.mustRun && same(known.props, props)) {
      known.usedIn = this.run;
      // For the functions, which can be new ones.
      known.props = props;
      return known.elements;
    }
    const instance: Instance = Object.assign(known ?? { elements: [] }, { props, usedIn: this.run, mustRun: false });
    instances.set(key, instance);
    this.running++;
    instance.elements = make(this.lasting(instance), instance.elements, instance);
    this.running--;
    return instance.elements;
  }

  /** The props, but with functions that call the newest ones, because the elements keep them. */
  private lasting(instance: Instance): any {
    const props = { ...instance.props };
    for (const name in props) {
      if (!isCallback(props[name])) continue;
      props[name] = (...args: unknown[]) => {
        if (this.running > 0) instance.mustRun = true;
        return instance.props[name](...args);
      };
    }
    return props;
  }
}

/** Not an element that is given as a prop, such as `icon={Star}`. */
const isCallback = (value: any): boolean => typeof value === "function" && !value.foundation && !value.feature && !value.interaction;

/** State and data are the same object only if nothing in them changed. */
function same(before: any, props: any): boolean {
  let count = 0;
  for (const name in props) {
    count++;
    if (before[name] !== props[name] && !(isCallback(before[name]) && isCallback(props[name]))) return false;
  }
  for (const _ in before) count--;
  return count === 0;
}
