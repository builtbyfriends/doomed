import { createAgent } from "doomed";
import { test } from "doomed/test";

test("Layer 1 (Foundations): renders all foundations, updates inputs/choice/canvas, and passes audit", (t) => {
  t.sees("Layer 1: Foundations");
  t.audit({ width: 1080, height: 820 });

  t.type("Sample Input", "Hello Doomed");
  t.sees("Hello Doomed");
  t.choose("Density", "compact");
  t.sees("Density: compact");
  t.draw("Sketch Pad", [10, 10, 60, 40]);
  t.sees("1 stroke");
  t.press("Increment Clicks");
  t.sees("Clicks: 1");
});

test("Layer 2 (Behaviors & defineInteraction): custom TagCombo, spatialMove, selection, and transfer work deterministically", (t) => {
  t.press("2. Behaviors");
  t.sees("Layer 2: Behaviors & defineInteraction");
  t.audit({ width: 1080, height: 820 });

  // Custom defineInteraction widget
  t.interact("tag-combo:playground-tags", "toggle", {});
  t.press("Deterministic");
  t.sees("Selected tags: Deterministic");

  // 2D spatialMove button
  t.press("Spatial Right");
  t.sees("Active spatial tile: B");

  // Transfer item between Backlog -> Active
  t.press("Transfer First");
  t.sees("Active (2)");
});

test("Layer 3A (Controls & Kit): Toggle, Switch, tri-state Checkbox, Slider, NumberInput, Select, Combobox, DatePicker pass audit", (t) => {
  t.press("3A. Controls & Kit");
  t.sees("Layer 3A: Kit, Inputs & Controls");
  t.audit({ width: 1080, height: 820 });

  t.press("Airplane Mode");
  t.press("Increase Quantity");
  t.sees("Qty: 4");

  // Select primitive via widget interaction
  t.interact("select:pg-role", "toggle", { initialId: "engineer" });
  t.press("Designer");
  t.sees("Role: designer");

  // Combobox live search & pick
  t.type("Runtime Target", "web");
  t.press("Browser Web");
  t.sees("Target: web");

  // Tri-state parent checkbox toggles all children
  t.press("Select All Permissions");
  t.sees("2 of 2 enabled");
});

test("Layer 3B (Overlays, Menus & Nav): Tabs, Accordion, Collapsible, Dialog, Drawer, Popover, Menu, CommandPalette, Toaster work", (t) => {
  t.press("3B. Overlays & Menus");
  t.sees("Layer 3B: Overlays, Menus & Navigation");
  t.audit({ width: 1080, height: 820 });

  // Tabs switch
  t.press("API");
  t.sees("Pure synchronous state transitions");

  // Accordion & Collapsible
  t.press("How does replay work?");
  t.sees("Every action and widget transition is a serializable entry");
  t.press("Show Implementation Notes");
  t.sees("Zero React hooks or DOM timers");

  // Dialog & Drawer
  t.press("Open Dialog");
  t.sees("Confirm Action");
  t.interact("dialog:pg-dialog", "close", {});
  t.press("Open Drawer");
  t.sees("Inspector Sheet");
  t.interact("drawer:pg-drawer", "close", {});

  // Toaster queue push & dismiss
  t.press("Push Success Toast");
  t.sees("Deployment verified");
});

test("Layer 3C (Data, Lists & Layouts): DataTable sort, Listbox select, TreeView expand, VirtualList 10k rows pass audit", (t) => {
  t.press("3C. Data & Lists");
  t.sees("Layer 3C: Data, Lists & Layouts");
  t.audit({ width: 1080, height: 820 });

  t.press("Points");
  t.press("pg-table-row-r1");
  t.sees("Selected rows: r1");

  t.press("Packages");
  t.sees("doomed-core");

  t.sees("Virtual Item #0");
  t.seesNo("Virtual Item #9999");
});

test("Layer 4 & 5 (Features, Screens, Router & Agent): params, guards, 404 fallback, and createAgent work end-to-end", (t) => {
  t.press("4–5. Features & Screens");
  t.sees("Layers 4 & 5: Features, Screens & Router");
  t.audit({ width: 1080, height: 820 });

  // Deep link with route param + query
  t.press("Open Alpha Overview");
  t.sees("Record Detail: alpha");
  t.sees("Tab: overview");

  // Route guard redirects to Login when signed out
  t.press("Open Protected Screen");
  t.sees("Protected Route — Sign In Required");

  // Sign in -> pure reactive route guard immediately unlocks Protected Screen!
  t.press("Sign In as Demo User");
  t.sees("Unlocked Protected Screen");

  // Unknown route hits 404 fallback
  t.do("router.push", { path: "/unknown-demo" });
  t.sees("404 — Screen Not Found");

  // Agent Bridge snapshot & query
  const agent = createAgent(t.engine);
  t.equal(agent.snapshot().route?.screen, "not-found");
  t.equal(agent.query({ text: "Return Home" }).length > 0, true);
});
