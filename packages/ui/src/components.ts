// Remembers what the components in a view returned, so that only those with other props run again.
import type { Element } from "./feature";

/** The components that one component, or the view itself, has directly in it. */
class Inside {
  readonly instances = new Map<unknown, Map<unknown, Instance>>();
  /** How many without a key there were of each component in this run, because then the order is all there is. */
  readonly withoutKey = new Map<unknown, number>();

  /** Forgets what wasn't used since that run. Returns the oldest run that something was used in. */
  prune(since: number): number {
    let oldest = Infinity;
    for (const [component, instances] of this.instances) {
      for (const [key, { usedIn, inside }] of instances) {
        if (usedIn < since) instances.delete(key);
        else oldest = Math.min(oldest, usedIn, inside?.prune(since) ?? Infinity);
      }
      if (instances.size === 0) this.instances.delete(component);
    }
    return oldest;
  }
}

interface Instance {
  props: any;
  elements: Element[];
  /** The last run of the view that used it. */
  usedIn: number;
  /** It called one of its functions to find out what to show. That can be different each time. */
  mustRun: boolean;
  /** Descendant `defineInteraction` widget versions observed during this component's last render. */
  widgets?: Map<string, number>;
  /**
   * Its own components. If two parents shared one, the elements that the first parent kept would call the functions that
   * the second one gave it.
   */
  inside?: Inside;
}

/** Rows that a filter hides often come back a moment later, so they stay for this many runs of the view. */
const KEPT_RUNS = 20;

/** The components in one view. */
export class Components {
  private readonly inside = new Inside();
  private run = 0;
  private lastPruned = 0;
  /** Stack of currently executing component instances so descendant widgets register as dependencies. */
  private readonly stack: Instance[] = [];
  private widgetVersion: ((id: string) => number) | undefined;
  private onWidgetUsed: ((id: string, version: number) => void) | undefined;

  /** Runs a view. What it didn't use for a while is forgotten. */
  update<T>(
    view: () => T,
    widgetVersion?: (id: string) => number,
    onWidgetUsed?: (id: string, version: number) => void,
  ): T {
    this.run++;
    this.stack.length = 0;
    this.widgetVersion = widgetVersion;
    this.onWidgetUsed = onWidgetUsed;
    this.inside.withoutKey.clear();
    let result: T;
    try {
      result = view();
    } finally {
      this.stack.length = 0;
      this.widgetVersion = undefined;
      this.onWidgetUsed = undefined;
    }
    // Skip scanning thousands of cached row instances when nothing can be older than KEPT_RUNS yet.
    if (this.run - this.lastPruned > KEPT_RUNS) {
      this.lastPruned = Math.min(this.run, this.inside.prune(this.run - KEPT_RUNS));
    }
    return result;
  }

  /** Records a descendant widget dependency on every currently executing ancestor component and view collector. */
  recordWidget(id: string, version: number): void {
    for (let i = 0; i < this.stack.length; i++) {
      const inst = this.stack[i]!;
      inst.widgets ??= new Map();
      inst.widgets.set(id, version);
    }
    this.onWidgetUsed?.(id, version);
  }

  private sameWidgets(widgets: Map<string, number> | undefined): boolean {
    if (!widgets || widgets.size === 0) return true;
    const lookup = this.widgetVersion;
    if (!lookup) return false;
    for (const [id, ver] of widgets) {
      if (lookup(id) !== ver) return false;
    }
    return true;
  }

  /** What a component shows. `make` runs it, and is only called when that can be different from last time. */
  elements(component: unknown, props: any, make: (props: any, before: Element[], by: object) => Element[]): Element[] {
    const parent = this.stack.at(-1);
    const { instances: all, withoutKey } = parent ? (parent.inside ??= new Inside()) : this.inside;
    let instances = all.get(component);
    if (!instances) all.set(component, (instances = new Map()));
    const explicitKey = props.key !== undefined ? props.key : props.id !== undefined ? `id:${String(props.id)}` : undefined;
    const nth = explicitKey === undefined ? (withoutKey.get(component) ?? 0) : undefined;
    if (nth !== undefined) withoutKey.set(component, nth + 1);
    // A number can also be a key.
    const key = nth === undefined ? explicitKey : `without key ${nth}`;
    const known = instances.get(key);
    // Two with the same key are a mistake, but both show.
    if (known?.usedIn === this.run) return make(props, [], {});
    if (known && !known.mustRun && same(known.props, props) && this.sameWidgets(known.widgets)) {
      known.usedIn = this.run;
      // Propagate cached descendant widget dependencies up to outer enclosing components and view collector on cache hits.
      if (known.widgets) {
        for (const [id, ver] of known.widgets) this.recordWidget(id, ver);
      }
      // For the functions, which can be new ones.
      known.props = props;
      return known.elements;
    }
    const instance: Instance = Object.assign(known ?? { elements: [] }, {
      props,
      usedIn: this.run,
      mustRun: false,
      widgets: undefined,
    });
    instances.set(key, instance);
    instance.inside?.withoutKey.clear();
    this.stack.push(instance);
    try {
      instance.elements = make(this.lasting(instance), instance.elements, instance);
    } finally {
      this.stack.pop();
    }
    return instance.elements;
  }

  /** The props, but with functions that call the newest ones, because the elements keep them. */
  private lasting(instance: Instance): any {
    const props = { ...instance.props };
    for (const name in props) {
      if (!isCallback(props[name])) continue;
      props[name] = (...args: unknown[]) => {
        if (this.stack.length > 0) instance.mustRun = true;
        return instance.props[name]?.(...args);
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
