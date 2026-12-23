// Doomed 5-Layer Interactive Component Playground (Foundations -> Behaviors -> Primitives -> Features -> Screens).
import { app, CommandPalette, createRouter, feature } from "doomed";
import { PlaygroundShell } from "./components/Shell";
import { Architecture, AuthPrompt } from "./features/architecture";
import { Behaviors } from "./features/behaviors";
import { Controls } from "./features/controls";
import { DataShowcase } from "./features/data";
import { Foundations } from "./features/foundations";
import { Overlays } from "./features/overlays";
import {
  ArchitectureScreen,
  LoginScreen,
  NotFoundScreen,
  ProtectedScreen,
  RecordDetailScreen,
} from "./screens/ArchitectureScreens";
import {
  BehaviorsScreen,
  ControlsScreen,
  DataScreen,
  FoundationsScreen,
  OverlaysScreen,
} from "./screens/LayerScreens";

export const Router = createRouter({
  screens: [
    FoundationsScreen,
    BehaviorsScreen,
    ControlsScreen,
    OverlaysScreen,
    DataScreen,
    ArchitectureScreen,
    RecordDetailScreen,
    ProtectedScreen,
    LoginScreen,
  ],
  initial: "/",
  fallback: NotFoundScreen,
});

const LAYER_META: Record<string, { badge: string; title: string; subtitle: string }> = {
  foundations: {
    badge: "Layer 1",
    title: "Layer 1: Foundations",
    subtitle: "Core visual primitives (Text, Surface, Stack, Grid, Scroll, Icon, Image, Link, Press, Input, TextArea, Choice, Canvas) + Gesture Arena & Roving arbitration.",
  },
  behaviors: {
    badge: "Layer 2",
    title: "Layer 2: Behaviors & defineInteraction",
    subtitle: "Pure deterministic behavior kernels (selection, spatialMove, roving, typeahead, transfer, createChange) + custom zero-hooks defineInteraction primitives.",
  },
  controls: {
    badge: "Layer 3A",
    title: "Layer 3A: Kit, Inputs & Controls",
    subtitle: "Display kit (Badge, Banner, Card, Section, Progress, FieldRow, EmptyState) + Switch, Toggle, tri-state Checkbox, Slider, NumberInput, Select, Combobox, Calendar, DatePicker.",
  },
  overlays: {
    badge: "Layer 3B",
    title: "Layer 3B: Overlays, Menus & Navigation",
    subtitle: "Tabs, Accordion, Collapsible, Dialog, Modal, Drawer, Popover, Tooltip, Menu, ContextMenu, CommandPalette, Toast & Toaster.",
  },
  data: {
    badge: "Layer 3C",
    title: "Layer 3C: Data, Lists & Layouts",
    subtitle: "Sortable multi-select DataTable, Listbox, TreeView, ReorderList, draggable SplitPane, and live 10,000-row VirtualList.",
  },
  architecture: {
    badge: "Layers 4–5",
    title: "Layers 4 & 5: Features, Screens & Router",
    subtitle: "Feature state & checks, typed route params/queries, reactive route guards, history navigation, 404 fallback, and runtime Agent/WebMCP bridge.",
  },
};

const Chrome = feature("chrome", {
  uses: { arch: Architecture, router: Router },
  state: {},
  actions: {},
  view: (_s, _a, _db, { arch, router }) => {
    const resolved = Router.router.resolve(router.state.path, { architecture: arch.state });
    const key = resolved.screen?.screen ?? "architecture";
    const meta = LAYER_META[key] ?? {
      badge: "Layer 5",
      title: resolved.title ?? "Doomed Playground",
      subtitle: `Active route: ${resolved.path}`,
    };
    const go = (path: string) => router.actions.push({ path });

    return (
      <>
        <PlaygroundShell
          currentPath={resolved.path}
          layerBadge={meta.badge}
          title={meta.title}
          subtitle={meta.subtitle}
          onNavigate={go}
          onOpenPalette={() => arch.actions.openPalette()}
          onCycleTheme={() => arch.actions.cycleTheme()}
          themeLabel={arch.state.theme}
        >
          <Router />
        </PlaygroundShell>

        <CommandPalette
          id="global-cmdk"
          open={arch.state.paletteOpen}
          onDismiss={() => arch.actions.closePalette()}
          groups={[
            {
              heading: "Jump to Layer",
              items: [
                { id: "l1", label: "Layer 1: Foundations", shortcut: "1", onSelect: () => go("/") },
                { id: "l2", label: "Layer 2: Behaviors & defineInteraction", shortcut: "2", onSelect: () => go("/behaviors") },
                { id: "l3a", label: "Layer 3A: Controls & Kit", shortcut: "3", onSelect: () => go("/controls") },
                { id: "l3b", label: "Layer 3B: Overlays & Menus", shortcut: "4", onSelect: () => go("/overlays") },
                { id: "l3c", label: "Layer 3C: Data & Lists", shortcut: "5", onSelect: () => go("/data") },
                { id: "l45", label: "Layers 4–5: Features & Screens", shortcut: "6", onSelect: () => go("/architecture") },
              ],
            },
            {
              heading: "Appearance",
              items: [
                { id: "theme", label: "Cycle Theme (System / Light / Dark)", shortcut: "T", onSelect: () => arch.actions.cycleTheme() },
              ],
            },
          ]}
        />
      </>
    );
  },
});

export default app({
  title: "Doomed Playground",
  features: [Foundations, Behaviors, Controls, Overlays, DataShowcase, Architecture, AuthPrompt, Router, Chrome],
  view: () => <Chrome />,
});
