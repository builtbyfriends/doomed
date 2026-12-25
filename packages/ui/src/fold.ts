// In a narrow window, a sidebar leaves too little room for the page. So it goes behind a button and opens as a drawer.
import type { Element } from "./feature";

/** The least room for what is next to a sidebar. With less, the sidebar folds. */
const MIN_PAGE = 360;

const isSidebar = (element: Element): boolean => element.props?.width === "sidebar" && element.type !== "Overlay";

function headingOf(elements: readonly Element[]): string | undefined {
  for (const { type, props } of elements) {
    if (type === "Text" && props.role === "heading") return props.children.map((child: Element) => child.props.value ?? "").join("");
    const inside = type !== "Overlay" && Array.isArray(props.children) ? headingOf(props.children) : undefined;
    if (inside !== undefined) return inside;
  }
  return undefined;
}

export class SidebarFold {
  /** The open sidebar, and the heading of the page when it opened. */
  private open: { name: string; heading: string | undefined } | undefined;
  /** Elements that didn't change stay the same objects, so only what changed is drawn again. */
  private folded = new WeakMap<Element, { open: string | undefined; element: Element }>();

  constructor(private readonly changed: () => void) {}

  /** The screen as this width shows it. */
  fit(elements: Element[], width: number, sidebarWidth: number): Element[] {
    if (width >= this.widest(elements, sidebarWidth) + MIN_PAGE) {
      this.open = undefined;
      return elements;
    }
    // Someone who picked another page in the sidebar wants to see it.
    if (this.open && this.open.heading !== headingOf(this.pagesOf(elements))) this.open = undefined;
    const fitted = elements.map((element) => this.fold(element));
    return fitted.every((element, index) => element === elements[index]) ? elements : fitted;
  }

  /** The width of the widest sidebar. One without a width of its own has the one from the design. */
  private widest(elements: readonly Element[], usual: number): number {
    return elements.reduce((most, element) => {
      if (isSidebar(element)) return Math.max(most, element.props.maxWidth ?? usual);
      const { children } = element.props;
      return (element.type === "Stack" || element.type === "Surface") && Array.isArray(children) ? Math.max(most, this.widest(children, usual)) : most;
    }, 0);
  }

  private pagesOf(elements: readonly Element[]): Element[] {
    return elements.flatMap((element) =>
      isSidebar(element) || element.type === "Overlay" ? [] : element.type === "Stack" && element.props.children.some(isSidebar) ? this.pagesOf(element.props.children) : [element],
    );
  }

  private fold(element: Element): Element {
    if ((element.type !== "Stack" && element.type !== "Surface") || isSidebar(element)) return element;
    const known = this.folded.get(element);
    if (known && known.open === this.open?.name) return known.element;
    const children: Element[] = element.props.children;
    const inside = children.map((child) => this.fold(child));
    const isShell = element.type === "Stack" && element.props.direction === "row" && children.some(isSidebar) && !children.every(isSidebar);
    const result = isShell
      ? this.shell(element, inside)
      : inside.every((child, index) => child === children[index])
        ? element
        : { ...element, props: { ...element.props, children: inside } };
    this.folded.set(element, { open: this.open?.name, element: result });
    return result;
  }

  /** A row with a sidebar, as a column: a bar with a button for each sidebar, then the page. */
  private shell(element: Element, children: Element[]): Element {
    const { direction: _direction, align: _align, spread: _spread, endCount: _endCount, ...props } = element.props;
    const sidebars = children.filter(isSidebar).map((sidebar, index) => ({ sidebar, name: String(sidebar.props.label ?? sidebar.props.id ?? `Sidebar ${index + 1}`) }));
    const by = element.by;
    const part = (type: string, props: Record<string, unknown>): Element => ({ type, props, ...(by && { by }) });
    const text = (value: string): Element => part("text", { value });
    const bar = part("Surface", {
      key: "sidebar-bar",
      color: "surfaceLow",
      padding: "xs",
      radius: "none",
      border: "none",
      children: [
        part("Stack", {
          direction: "row",
          gap: "xs",
          children: sidebars.map(({ name }) =>
            part("Press", {
              key: name,
              label: `Open ${name}`,
              variant: "ghost",
              onPress: () => this.show(name, headingOf(this.pagesOf(children))),
              children: [
                part("Stack", {
                  direction: "row",
                  gap: "xs",
                  align: "center",
                  children: [part("Icon", { name: "sidebar", size: 16, color: "muted" }), part("Text", { size: "sm", children: [text(name)] })],
                }),
              ],
            }),
          ),
        }),
      ],
    });
    const pages = children
      .filter((child) => !isSidebar(child) && child.type !== "Overlay")
      // The page keeps the square edges that it has next to a sidebar.
      .map((page) => ({ ...page, props: { ...(page.type === "Surface" && { radius: "none", border: "none" }), ...page.props, height: "fill" } }));
    const drawers = sidebars
      .filter(({ name }) => name === this.open?.name)
      .map(({ sidebar, name }) => {
        const { width: _width, ...own } = sidebar.props;
        return part("Overlay", {
          key: `drawer-${name}`,
          label: name,
          kind: "modal",
          side: "left",
          open: true,
          onDismiss: () => this.show(undefined),
          children: [{ ...sidebar, props: { color: "surfaceLow", border: "none", ...own, radius: "none", height: "fill" } }],
        });
      });
    return {
      ...element,
      props: { ...props, gap: "none", divided: true, height: "fill", children: [bar, ...pages, ...drawers, ...children.filter((child) => child.type === "Overlay")] },
    };
  }

  private show(name: string | undefined, heading?: string): void {
    this.open = name === undefined ? undefined : { name, heading };
    this.changed();
  }
}
