// Layer 5: Declarative screen() + createRouter() completing Components -> Features -> Screens.
// Because a Router IS a standard Doomed Feature, every navigation is serializable, deterministic,
// replayable in Engine.snapshot(), testable in AppTest, and inspectable by createAgent().
import { jsx } from "./jsx-runtime";
import { feature, Text, type Feature, type Node } from "./feature";
import { list, number, text, type Field } from "@doomed/protocol/fields";

export interface RouteMatch {
  params: Record<string, string>;
  query: Record<string, string>;
}

/** Parses query parameters and matches a URL pattern (supporting `:param` and `*` wildcards). */
export function matchPath(pattern: string, fullPath: string): RouteMatch | null {
  const qIdx = fullPath.indexOf("?");
  const rawPathname = qIdx === -1 ? fullPath : fullPath.slice(0, qIdx);
  const rawQuery = qIdx === -1 ? "" : fullPath.slice(qIdx + 1);

  const query: Record<string, string> = {};
  if (rawQuery) {
    const sp = new URLSearchParams(rawQuery);
    sp.forEach((v, k) => {
      query[k] = v;
    });
  }

  if (pattern === "*") return { params: {}, query };

  const normalize = (p: string) =>
    p
      .split("/")
      .map((s) => s.trim())
      .filter(Boolean);

  const patSegs = normalize(pattern);
  const pathSegs = normalize(rawPathname);

  const hasWildcardTail = patSegs[patSegs.length - 1] === "*";
  if (!hasWildcardTail && patSegs.length !== pathSegs.length) return null;
  if (hasWildcardTail && pathSegs.length < patSegs.length - 1) return null;

  const params: Record<string, string> = {};
  for (let i = 0; i < patSegs.length; i++) {
    const pSeg = patSegs[i]!;
    if (pSeg === "*") {
      params["*"] = pathSegs.slice(i).map(decodeURIComponent).join("/");
      break;
    }
    const vSeg = pathSegs[i]!;
    if (pSeg.startsWith(":")) {
      params[pSeg.slice(1)] = decodeURIComponent(vSeg);
    } else if (pSeg !== vSeg) {
      return null;
    }
  }
  return { params, query };
}

/** Builds a concrete URL path from a route pattern, parameter map, and optional query dictionary. */
export function formatPath(
  pattern: string,
  params: Record<string, string | number> = {},
  query: Record<string, string | number | boolean | undefined> = {},
): string {
  const pathname = pattern.replace(/:([A-Za-z0-9_]+)/g, (_m, key) =>
    key in params ? encodeURIComponent(String(params[key])) : `:${key}`,
  );
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined) sp.set(k, String(v));
  }
  const qs = sp.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

export interface ScreenContext<Params extends Record<string, string> = Record<string, string>> {
  path: string;
  params: Params;
  query: Record<string, string>;
  navigate: (path: string, options?: { replace?: boolean }) => void;
  back: () => void;
  forward: () => void;
  canBack: boolean;
  canForward: boolean;
}

export interface ScreenGuardContext<Params extends Record<string, string> = Record<string, string>> {
  path: string;
  params: Params;
  query: Record<string, string>;
  state: Record<string, any>;
}

export interface ScreenDefinition<Params extends Record<string, string> = Record<string, string>> {
  /** Route pattern such as `"/"`, `"/issues/:id"`, or `"*"`. */
  path: string;
  /** Static title or dynamic resolver for window/document titles and agent snapshots. */
  title?: string | ((ctx: { params: Params; query: Record<string, string> }) => string);
  /** Optional semantic description for agents and documentation. */
  description?: string;
  /** Pure route guard: return a redirect path (e.g. `"/login"`) to redirect, or `null`/`undefined` to allow. */
  guard?: (ctx: ScreenGuardContext<Params>) => string | null | undefined;
  /** Optional layout wrapper around the screen's rendered view. */
  layout?: (content: Node, ctx: ScreenContext<Params>) => Node;
  /** Composes Features and Components for this screen. */
  view: (ctx: ScreenContext<Params>) => Node;
}

export interface Screen<Params extends Record<string, string> = Record<string, string>> {
  readonly screen: string;
  readonly definition: ScreenDefinition<Params>;
}

/** Declares a routeable Screen composing Features and Components. */
export function screen<Params extends Record<string, string> = Record<string, string>>(
  name: string,
  definition: ScreenDefinition<Params>,
): Screen<Params> {
  return { screen: name, definition };
}

export interface RouterOptions {
  /** Feature name in Engine state (defaults to `"router"`). */
  name?: string;
  /** Ordered list of screens to match. */
  screens: readonly Screen<any>[];
  /** Initial route path (defaults to `"/"`). */
  initial?: string;
  /** Optional fallback screen rendered when no route matches (e.g. 404). */
  fallback?: Screen<any>;
}

export interface ResolvedRoute {
  path: string;
  screen: Screen<any> | null;
  params: Record<string, string>;
  query: Record<string, string>;
  title?: string;
}

export type RouterStateShape = {
  path: Field<string>;
  history: Field<string[]>;
  index: Field<number>;
};

export type RouterActionInputs = {
  push: { path: Field<string> };
  replace: { path: Field<string> };
  back: {};
  forward: {};
};

export interface RouterFeature extends Feature<RouterStateShape, undefined, RouterActionInputs> {
  router: {
    name: string;
    screens: readonly Screen<any>[];
    initial: string;
    fallback?: Screen<any>;
    resolve: (path: string, allState: Record<string, any>) => ResolvedRoute;
  };
}

/**
 * Creates a deterministic, serializable Router Feature from `screen()` definitions.
 * Mount `<Router />` in your `app({ features: [..., Router], view: () => <Router /> })`.
 */
export function createRouter(options: RouterOptions): RouterFeature {
  const name = options.name ?? "router";
  const initial = options.initial ?? "/";

  const matchOne = (path: string): { screen: Screen<any> | null; match: RouteMatch } => {
    for (const sc of options.screens) {
      const m = matchPath(sc.definition.path, path);
      if (m) return { screen: sc, match: m };
    }
    if (options.fallback) {
      const m = matchPath(options.fallback.definition.path, path) ?? { params: {}, query: {} };
      return { screen: options.fallback, match: m };
    }
    return { screen: null, match: { params: {}, query: {} } };
  };

  const resolve = (startPath: string, allState: Record<string, any>): ResolvedRoute => {
    let curPath = startPath;
    for (let depth = 0; depth < 8; depth++) {
      const { screen: found, match } = matchOne(curPath);
      if (!found) return { path: curPath, screen: null, params: match.params, query: match.query };
      const redirect = found.definition.guard?.({
        path: curPath,
        params: match.params,
        query: match.query,
        state: allState,
      });
      if (redirect && redirect !== curPath) {
        curPath = redirect;
        continue;
      }
      const title =
        typeof found.definition.title === "function"
          ? found.definition.title({ params: match.params, query: match.query })
          : found.definition.title;
      return { path: curPath, screen: found, params: match.params, query: match.query, title };
    }
    const { screen: found, match } = matchOne(curPath);
    return { path: curPath, screen: found, params: match.params, query: match.query };
  };

  const routerFeature = feature(name, {
    state: {
      path: text(initial),
      history: { ...list(text()), first: [initial] },
      index: number(0),
    },
    actions: {
      push: {
        input: { path: text() },
        run: (s, { path }) => {
          if (s.path === path) return;
          const next = s.history.slice(0, s.index + 1);
          next.push(path);
          s.history = next;
          s.index = next.length - 1;
          s.path = path;
        },
      },
      replace: {
        input: { path: text() },
        run: (s, { path }) => {
          const next = [...s.history];
          next[s.index] = path;
          s.history = next;
          s.path = path;
        },
      },
      back: {
        run: (s) => {
          if (s.index > 0) {
            s.index--;
            s.path = s.history[s.index]!;
          }
        },
      },
      forward: {
        run: (s) => {
          if (s.index < s.history.length - 1) {
            s.index++;
            s.path = s.history[s.index]!;
          }
        },
      },
    },
    view: (s, a, _db, uses: any) => {
      const allState: Record<string, any> = uses?.__allState ?? {};
      const resolved = resolve(s.path, allState);
      if (!resolved.screen) {
        return jsx(Text, { color: "muted", children: `No route matched "${resolved.path}"` });
      }
      const ctx: ScreenContext = {
        path: resolved.path,
        params: resolved.params,
        query: resolved.query,
        navigate: (path, opts) => (opts?.replace ? a.replace({ path }) : a.push({ path })),
        back: () => a.back(),
        forward: () => a.forward(),
        canBack: s.index > 0,
        canForward: s.index < s.history.length - 1,
      };
      const body = resolved.screen.definition.view(ctx);
      return resolved.screen.definition.layout ? resolved.screen.definition.layout(body, ctx) : body;
    },
  });

  // Mark router feature so Engine provides read-only app state for pure reactive route guards.
  (routerFeature.definition as any).__readsAllState = true;

  return Object.assign(routerFeature, {
    router: {
      name,
      screens: options.screens,
      initial,
      fallback: options.fallback,
      resolve,
    },
  }) as unknown as RouterFeature;
}
