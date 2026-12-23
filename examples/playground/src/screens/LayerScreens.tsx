// Layer 5: Screens for Layers 1, 2, 3A, 3B, and 3C.
import { screen } from "doomed";
import { Behaviors } from "../features/behaviors";
import { Controls } from "../features/controls";
import { DataShowcase } from "../features/data";
import { Foundations } from "../features/foundations";
import { Overlays } from "../features/overlays";

export const FoundationsScreen = screen("foundations", {
  path: "/",
  title: "Layer 1: Foundations",
  description: "All Doomed visual foundations and Layer 1 input arbitration primitives.",
  view: () => <Foundations />,
});

export const BehaviorsScreen = screen("behaviors", {
  path: "/behaviors",
  title: "Layer 2: Behaviors & defineInteraction",
  description: "Pure deterministic behaviors and custom defineInteraction widgets.",
  view: () => <Behaviors />,
});

export const ControlsScreen = screen("controls", {
  path: "/controls",
  title: "Layer 3A: Kit, Inputs & Controls",
  description: "Display kit components and interactive form/date/range controls.",
  view: () => <Controls />,
});

export const OverlaysScreen = screen("overlays", {
  path: "/overlays",
  title: "Layer 3B: Overlays, Menus & Navigation",
  description: "Tabs, disclosure, modals, drawers, popovers, tooltips, menus, and toasts.",
  view: () => <Overlays />,
});

export const DataScreen = screen("data", {
  path: "/data",
  title: "Layer 3C: Data, Lists & Layouts",
  description: "DataTable, Listbox, TreeView, ReorderList, SplitPane, and 10k-row VirtualList.",
  view: () => <DataShowcase />,
});
