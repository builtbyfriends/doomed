// Automated WAI-ARIA APG & keyboard pattern conformance checker (Doomed's zero-DOM counterpart to @ui-sdk/core/testing).
// Runs headlessly against Surface in ~1ms with zero browser, DOM, or external dependencies.
import { auditFrame } from "./audit";
import type { Element } from "../feature";
import type { Surface } from "../surface";

export type PatternName =
  | "tabs"
  | "select"
  | "combobox"
  | "menu"
  | "menubar"
  | "accordion"
  | "dialog"
  | "alert-dialog"
  | "slider"
  | "range-slider"
  | "meter"
  | "tree"
  | "listbox"
  | "radio-group"
  | "toolbar"
  | "toggle-group"
  | "checkbox"
  | "switch"
  | "grid"
  | "carousel"
  | "rating"
  | "otp-input"
  | "pagination"
  | "stepper"
  | "breadcrumb"
  | "disclosure"
  | "hover-card"
  | "tooltip";

interface FlatNode {
  el: Element;
  ancestors: Element[];
}

function flatten(elements: readonly Element[], ancestors: Element[] = [], out: FlatNode[] = []): FlatNode[] {
  for (const el of elements) {
    out.push({ el, ancestors });
    const children: Element[] | undefined = el.props?.children;
    if (Array.isArray(children) && children.length > 0) {
      flatten(children, [...ancestors, el], out);
    }
  }
  return out;
}

const hasRole = (el: Element, role: string): boolean => el.props?.a11y?.role === role;
const hasAncestorRole = (n: FlatNode, role: string): boolean => n.ancestors.some((a) => hasRole(a, role));
const isInteractive = (el: Element): boolean => el.type === "Press" || el.type === "Input" || el.type === "Choice";

function checkRangeProps(el: Element, roleName: string, violations: string[]): void {
  const a11y = el.props?.a11y;
  const label = String(el.props?.label ?? el.props?.id ?? roleName);
  const min = a11y?.valueMin;
  const max = a11y?.valueMax;
  const now = a11y?.valueNow;
  if (
    typeof min !== "number" ||
    typeof max !== "number" ||
    typeof now !== "number" ||
    !Number.isFinite(min) ||
    !Number.isFinite(max) ||
    !Number.isFinite(now) ||
    min > max ||
    now < min ||
    now > max
  ) {
    violations.push(`${roleName} "${label}" must expose valid finite valueMin <= valueNow <= valueMax (got min=${min}, now=${now}, max=${max})`);
  }
  if (!String(el.props?.label ?? "").trim()) {
    violations.push(`${roleName} requires a non-empty accessible label`);
  }
}

/**
 * Verifies that a rendered `Surface` conforms to the WAI-ARIA Authoring Practices Guide (APG)
 * roles, hierarchy, state attributes, roving focus, and dismissal semantics for `pattern`.
 * Throws an Error listing every violation when non-conformant.
 */
export function checkPattern(surface: Surface, pattern: PatternName): void {
  surface.draw();
  const violations: string[] = [];

  // 1. Include all structural ARIA errors from auditFrame (duplicate IDs, orphaned roles, broken aria-controls, invalid ranges)
  const ariaFindings = auditFrame(surface, { checkContrast: false, checkLayoutShift: false }).filter((f) =>
    f.rule.startsWith("aria-"),
  );
  for (const f of ariaFindings) {
    violations.push(`[${f.rule}] ${f.detail}`);
  }

  const nodes = flatten(surface.elements);
  const idSet = new Set<string>();
  for (const { el } of nodes) {
    if (el.props?.id) idSet.add(String(el.props.id));
  }

  const byRole = (role: string) => nodes.filter((n) => hasRole(n.el, role));

  switch (pattern) {
    case "tabs": {
      const lists = byRole("tablist");
      if (lists.length === 0) violations.push(`Missing role="tablist" container`);
      for (const l of lists) {
        if (!l.el.props?.roving) violations.push(`tablist "${l.el.props?.label ?? l.el.props?.id ?? ""}" must enable roving focus`);
      }
      const tabs = byRole("tab");
      if (tabs.length === 0) violations.push(`Missing role="tab" elements inside tablist`);
      for (const t of tabs) {
        if (!hasAncestorRole(t, "tablist")) violations.push(`tab "${t.el.props?.label ?? ""}" must be nested inside role="tablist"`);
        if (t.el.props?.selected && (!t.el.props?.a11y?.controls || !idSet.has(String(t.el.props.a11y.controls)))) {
          violations.push(`Selected tab "${t.el.props?.label ?? ""}" must reference a mounted tabpanel via aria-controls`);
        }
      }
      const panels = byRole("tabpanel");
      if (panels.length === 0) violations.push(`Missing mounted role="tabpanel" for active tab`);
      break;
    }

    case "radio-group": {
      const groups = byRole("radiogroup");
      if (groups.length === 0) violations.push(`Missing role="radiogroup" container`);
      for (const g of groups) {
        if (!g.el.props?.roving) violations.push(`radiogroup "${g.el.props?.label ?? ""}" must enable roving focus`);
      }
      const radios = byRole("radio");
      if (radios.length === 0) violations.push(`Missing role="radio" items inside radiogroup`);
      for (const r of radios) {
        if (!hasAncestorRole(r, "radiogroup")) violations.push(`radio "${r.el.props?.label ?? ""}" must be inside role="radiogroup"`);
        if (typeof r.el.props?.a11y?.checked !== "boolean") {
          violations.push(`radio "${r.el.props?.label ?? ""}" must declare boolean a11y.checked`);
        }
      }
      break;
    }

    case "toolbar": {
      const bars = byRole("toolbar");
      if (bars.length === 0) violations.push(`Missing role="toolbar" container`);
      for (const b of bars) {
        if (!b.el.props?.roving) violations.push(`toolbar "${b.el.props?.label ?? ""}" must enable roving focus`);
        if (!String(b.el.props?.label ?? "").trim()) violations.push(`toolbar must have a non-empty accessible label`);
      }
      const controls = nodes.filter((n) => isInteractive(n.el) && hasAncestorRole(n, "toolbar"));
      if (controls.length === 0) violations.push(`toolbar must contain at least one interactive control`);
      break;
    }

    case "meter": {
      const meters = byRole("meter");
      if (meters.length === 0) violations.push(`Missing role="meter" element`);
      for (const m of meters) checkRangeProps(m.el, "meter", violations);
      break;
    }

    case "slider": {
      const sliders = byRole("slider");
      if (sliders.length === 0) violations.push(`Missing role="slider" element`);
      for (const sl of sliders) checkRangeProps(sl.el, "slider", violations);
      break;
    }

    case "range-slider": {
      const sliders = byRole("slider");
      const byParent = new Map<Element | null, FlatNode[]>();
      for (const sl of sliders) {
        const parent = sl.ancestors.at(-1) ?? null;
        const arr = byParent.get(parent) ?? [];
        arr.push(sl);
        byParent.set(parent, arr);
      }
      const rangeGroups = [...byParent.values()].filter((g) => g.length >= 2);
      if (rangeGroups.length === 0) {
        violations.push(`range-slider requires a group with at least 2 role="slider" thumbs (found ${sliders.length} total sliders)`);
      } else {
        for (const group of rangeGroups) {
          for (const sl of group) checkRangeProps(sl.el, "slider", violations);
          const lo = group[0]!.el.props?.a11y?.valueNow;
          const hi = group[1]!.el.props?.a11y?.valueNow;
          if (typeof lo === "number" && typeof hi === "number" && lo > hi) {
            violations.push(`range-slider lower thumb (${lo}) must be <= upper thumb (${hi})`);
          }
        }
      }
      break;
    }

    case "alert-dialog": {
      const alertDialogs = byRole("alertdialog");
      const openModals = nodes.filter((n) => n.el.type === "Overlay" && n.el.props?.kind === "modal" && n.el.props?.open);
      if (alertDialogs.length === 0) {
        violations.push(`Missing role="alertdialog" element (ensure AlertDialog is open)`);
      }
      const matchingModal = openModals.find((m) =>
        alertDialogs.some((ad) => ad.el === m.el || ad.ancestors.includes(m.el)),
      );
      if (matchingModal && matchingModal.el.props?.dismissOnOutsidePress !== false) {
        violations.push(`alert-dialog modal Overlay must set dismissOnOutsidePress={false} to require explicit user confirmation`);
      }
      const actions = nodes.filter(
        (n) => n.el.type === "Press" && alertDialogs.some((ad) => n.ancestors.includes(ad.el)),
      );
      if (alertDialogs.length > 0 && actions.length === 0) {
        violations.push(`alert-dialog must contain at least one explicit action button`);
      }
      break;
    }

    case "dialog": {
      const dialogs = byRole("dialog");
      const openModals = nodes.filter((n) => n.el.type === "Overlay" && n.el.props?.kind === "modal" && n.el.props?.open);
      if (dialogs.length === 0 && openModals.length === 0) {
        violations.push(`Missing open dialog or role="dialog" container`);
      }
      break;
    }

    case "menubar": {
      const bars = byRole("menubar");
      if (bars.length === 0) violations.push(`Missing role="menubar" container`);
      for (const b of bars) {
        if (!b.el.props?.roving) violations.push(`menubar "${b.el.props?.label ?? ""}" must enable roving focus`);
      }
      const triggers = nodes.filter((n) => n.el.type === "Press" && hasAncestorRole(n, "menubar"));
      if (triggers.length === 0) violations.push(`menubar must contain at least one menu trigger`);
      break;
    }

    case "menu": {
      const menus = byRole("menu");
      const triggers = nodes.filter((n) => n.el.type === "Press" && typeof n.el.props?.a11y?.expanded === "boolean");
      if (menus.length === 0 && triggers.length === 0) {
        violations.push(`Missing role="menu" or expandable menu trigger`);
      }
      for (const m of menus) {
        const items = nodes.filter((n) => hasRole(n.el, "menuitem") && n.ancestors.includes(m.el));
        if (items.length === 0) violations.push(`Open menu "${m.el.props?.label ?? ""}" has no role="menuitem" entries`);
      }
      break;
    }

    case "select":
    case "combobox": {
      const combos = byRole("combobox");
      if (combos.length === 0) violations.push(`Missing role="combobox" trigger/input`);
      for (const c of combos) {
        if (typeof c.el.props?.a11y?.expanded !== "boolean") {
          violations.push(`combobox "${c.el.props?.label ?? ""}" must expose boolean a11y.expanded`);
        }
        if (c.el.props?.a11y?.expanded === true) {
          const listboxes = byRole("listbox");
          if (listboxes.length === 0) violations.push(`Expanded combobox must mount role="listbox"`);
        }
      }
      break;
    }

    case "listbox": {
      const lists = byRole("listbox");
      if (lists.length === 0) violations.push(`Missing role="listbox" container`);
      const options = byRole("option");
      if (options.length === 0) violations.push(`listbox must contain at least one role="option"`);
      break;
    }

    case "tree": {
      const trees = byRole("tree");
      if (trees.length === 0) violations.push(`Missing role="tree" container`);
      const items = byRole("treeitem");
      if (items.length === 0) violations.push(`tree must contain at least one role="treeitem"`);
      for (const it of items) {
        if (typeof it.el.props?.a11y?.level !== "number" || it.el.props.a11y.level < 1) {
          violations.push(`treeitem "${it.el.props?.label ?? ""}" must expose numeric a11y.level >= 1`);
        }
      }
      break;
    }

    case "grid": {
      const grids = byRole("grid");
      if (grids.length === 0) violations.push(`Missing role="grid" container`);
      const cells = byRole("gridcell");
      if (cells.length === 0) violations.push(`grid must contain at least one role="gridcell"`);
      break;
    }

    case "accordion":
    case "disclosure": {
      const triggers = nodes.filter((n) => n.el.type === "Press" && typeof n.el.props?.a11y?.expanded === "boolean");
      if (triggers.length === 0) violations.push(`${pattern} requires at least one Press trigger with boolean a11y.expanded`);
      break;
    }

    case "checkbox": {
      const boxes = byRole("checkbox");
      if (boxes.length === 0) violations.push(`Missing role="checkbox" element`);
      for (const b of boxes) {
        const ch = b.el.props?.a11y?.checked;
        if (ch !== true && ch !== false && ch !== "mixed") {
          violations.push(`checkbox "${b.el.props?.label ?? ""}" must expose a11y.checked (boolean | "mixed")`);
        }
      }
      break;
    }

    case "switch": {
      const switches = byRole("switch");
      if (switches.length === 0) violations.push(`Missing role="switch" element`);
      for (const sw of switches) {
        if (typeof sw.el.props?.a11y?.checked !== "boolean") {
          violations.push(`switch "${sw.el.props?.label ?? ""}" must expose boolean a11y.checked`);
        }
      }
      break;
    }

    case "toggle-group": {
      const rovingGroups = nodes.filter((n) => Boolean(n.el.props?.roving));
      if (rovingGroups.length === 0) violations.push(`toggle-group requires a roving container`);
      const pressedBtns = nodes.filter(
        (n) => n.el.type === "Press" && (typeof n.el.props?.a11y?.checked === "boolean" || typeof n.el.props?.selected === "boolean"),
      );
      if (pressedBtns.length === 0) violations.push(`toggle-group requires at least one toggle button`);
      break;
    }

    case "breadcrumb":
    case "pagination":
    case "stepper": {
      const navs = byRole("navigation");
      if (navs.length === 0) violations.push(`${pattern} requires a role="navigation" landmark container`);
      break;
    }

    case "carousel": {
      const controls = nodes.filter((n) => n.el.type === "Press");
      if (controls.length < 2) violations.push(`carousel requires slide navigation controls`);
      break;
    }

    case "rating": {
      const sliders = byRole("slider");
      const radios = byRole("radiogroup");
      if (sliders.length === 0 && radios.length === 0) {
        violations.push(`rating must expose role="slider" or role="radiogroup" semantics`);
      }
      for (const sl of sliders) checkRangeProps(sl.el, "rating", violations);
      break;
    }

    case "otp-input": {
      const inputs = nodes.filter((n) => n.el.type === "Input");
      if (inputs.length < 2) violations.push(`otp-input requires multiple digit Input slots (found ${inputs.length})`);
      break;
    }

    case "hover-card":
    case "tooltip": {
      const triggers = nodes.filter((n) => Boolean(n.el.props?.onHoverChange) || isInteractive(n.el));
      if (triggers.length === 0) violations.push(`${pattern} requires an interactive or hoverable trigger`);
      break;
    }
  }

  if (violations.length > 0) {
    throw new Error(`checkPattern("${pattern}") failed:\n${violations.map((v) => `  - ${v}`).join("\n")}`);
  }
}
