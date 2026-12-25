import { createAgent } from "doomed";
import { test } from "doomed/test";

test("Kitchen Sink Showcase & Storybook Shell: Bento showcase, search filter, presets, live Controls, Actions log, and Copy JSX work", (t) => {
  // Default landing screen is the editorial Kitchen Sink Bento Showcase
  t.sees("Doomed Storybook");
  t.sees("Kitchen Sink");
  t.sees("Saltwater Hymns");
  t.sees("Choose your cabin.");
  t.sees("Helix team");
  t.sees("10,000");
  t.audit({ width: 1180, height: 820 });
  t.checkPattern("tabs", { width: 1180, height: 820 });
  t.checkPattern("radio-group", { width: 1180, height: 820 });

  // Interact with Sink cards (select Economy cabin, jump tracks, invite dialog)
  t.press("Economy");
  t.press("Invite people");
  t.sees("Invite to Helix team");
  t.press("Cancel Invite");

  // Switch to Select & Combobox story -> verify Controls, Actions log, Presets, A11y & Docs, and search
  t.do("router.push", { path: "/story/select-combobox" });
  t.sees("Select & Combobox");
  t.audit({ width: 1180, height: 820 });
  t.checkPattern("select", { width: 1180, height: 820 });

  // Interact with default Select story -> updates value AND logs into Actions addon!
  t.interact("select:sb-role", "toggle", { initialId: "engineer" });
  t.press("Designer");
  t.sees("Role: designer");

  // Switch to Actions addon tab and verify live callback stream
  t.press("Actions (1)");
  t.sees('Select.onChange("designer")');
  t.press("Clear Actions");
  t.sees("Actions (0)");

  // Preset pill switches Select to Multi-Select mode
  t.press("Preset: Multi-Select");
  t.sees("MULTI-SELECT DROPDOWN");
  t.press("Regions");
  t.press("EU West");
  t.sees("Regions: us, eu");

  // A11y & Docs tab copies JSX snippet to clipboard
  t.press("A11y & Docs");
  t.press("Copy JSX");
  t.equal(t.clipboard.length, 1);
  t.sees("Copied JSX snippet to clipboard");

  // Sidebar search filters down stories live
  t.type("Filter stories", "cropper");
  t.sees("FileInput & ImageCropper");
  t.seesNo("DataTable");
});

test("Layer 1 & 2 Stories: Canvas, Inputs, and defineInteraction TagCombo render cleanly and pass audit", (t) => {
  t.do("router.push", { path: "/story/canvas-gestures" });
  t.sees("Canvas, Gestures & Roving");
  t.audit({ width: 1180, height: 820 });
  t.draw("Sketch Pad", [10, 10, 60, 40]);
  t.sees("1 stroke drawn");

  t.do("router.push", { path: "/story/behaviors-interaction" });
  t.sees("defineInteraction & Behaviors");
  t.audit({ width: 1180, height: 820 });
  t.interact("tag-combo:playground-tags", "toggle", {});
  t.press("Deterministic");
  t.sees("Selected tags: Deterministic");
});

test("Layer 3 Forms Stories: Field/Autocomplete, Otp/Date/Time, Tags/Color, Radio/Checkbox, Sliders/Rating, Calendar, File/Cropper", (t) => {
  t.do("router.push", { path: "/story/field-autocomplete" });
  t.audit({ width: 1180, height: 820 });
  t.type("City", "Am");
  t.press("Amsterdam");
  t.sees("City value: Amsterdam");

  t.do("router.push", { path: "/story/otp-date-time" });
  t.audit({ width: 1180, height: 820 });
  t.type("Security PIN digit 1", "7391");
  t.sees("Verified PIN: 7391");

  t.do("router.push", { path: "/story/tags-color" });
  t.audit({ width: 1180, height: 820 });
  t.type("Keywords", "wasm,");
  t.sees("Tags (3): doomed, ts, wasm");

  t.do("router.push", { path: "/story/radio-checkbox" });
  t.audit({ width: 1180, height: 820 });
  t.checkPattern("radio-group", { width: 1180, height: 820 });

  t.do("router.push", { path: "/story/sliders-rating" });
  t.audit({ width: 1180, height: 820 });
  t.checkPattern("range-slider", { width: 1180, height: 820 });

  t.do("router.push", { path: "/story/calendar-datepicker" });
  t.audit({ width: 1180, height: 820 });
  t.press("Preset: Range");
  t.sees("Range: 2026-06-10");

  t.do("router.push", { path: "/story/file-cropper" });
  t.audit({ width: 1180, height: 820 });
  t.press("Attach Sample Files");
  t.sees("architecture.pdf");
  t.press("Zoom In");
  t.sees("125%");
});

test("Layer 3 Overlays & Nav Stories: Tabs, Menubar/Toolbar, AlertDialog, Pagination/Stepper/Carousel pass audit & checkPattern", (t) => {
  t.do("router.push", { path: "/story/tabs-disclosure" });
  t.audit({ width: 1180, height: 820 });
  t.checkPattern("tabs", { width: 1180, height: 820 });
  t.press("API");
  t.sees("Pure synchronous state transitions");

  t.do("router.push", { path: "/story/menubar-toolbar" });
  t.audit({ width: 1180, height: 820 });
  t.checkPattern("menubar", { width: 1180, height: 820 });
  t.checkPattern("toolbar", { width: 1180, height: 820 });

  t.do("router.push", { path: "/story/dialogs-alerts" });
  t.audit({ width: 1180, height: 820 });
  t.press("Delete Sandbox");
  t.sees("Delete Sandbox?");
  t.checkPattern("alert-dialog", { width: 1180, height: 820 });
  t.press("Confirm Delete");
  t.sees("Confirmed destructive reset");

  t.do("router.push", { path: "/story/nav-flows" });
  t.audit({ width: 1180, height: 820 });
  t.press("Next Page");
  t.sees("Page 2/12");
  t.press("Next Step");
  t.sees("Verify auditFrame and checkPattern");
  t.press("Next Slide");
  t.sees("Slide 2: 50 accessible UI-SDK primitives");
});

test("Layer 3 Data & Display Stories: Meter, DataTable, TreeView/Listbox, VirtualList pass audit & checkPattern", (t) => {
  t.do("router.push", { path: "/story/display-kit" });
  t.audit({ width: 1180, height: 820 });
  t.checkPattern("meter", { width: 1180, height: 820 });

  t.do("router.push", { path: "/story/data-table" });
  t.audit({ width: 1180, height: 820 });
  t.press("Points");
  t.press("Gesture Arena, Layer 1, 8");
  t.sees("Selected rows (multiple): r1");

  t.do("router.push", { path: "/story/tree-listbox" });
  t.audit({ width: 1180, height: 820 });
  t.checkPattern("tree", { width: 1180, height: 820 });
  t.press("Packages");
  t.sees("doomed-core");

  t.do("router.push", { path: "/story/virtual-list" });
  t.audit({ width: 1180, height: 820 });
  t.sees("Virtual Item #0");
  t.seesNo("Virtual Item #9999");
});

test("Layer 4 & 5 Architecture Story: route params, reactive guard, 404 fallback, and createAgent work inside Storybook", (t) => {
  t.do("router.push", { path: "/architecture" });
  t.audit({ width: 1180, height: 820 });

  t.press("Open Alpha Overview");
  t.sees("Record Detail: alpha");
  t.sees("Tab: overview");

  t.press("Open Protected Screen");
  t.sees("Protected Route — Sign In Required");

  t.press("Sign In as Demo User");
  t.sees("Unlocked Protected Screen");

  t.do("router.push", { path: "/unknown-demo" });
  t.sees("404 — Screen Not Found");

  const agent = createAgent(t.engine);
  t.equal(agent.snapshot().route?.screen, "not-found");
  t.equal(agent.query({ text: "Return Home" }).length > 0, true);
});

test("Kitchen Sink cards respond to a real pointer and keys", (t) => {
  t.drag("sink-throw", { x: 20, ms: 900 });
  t.sees("0 thrown");
  t.drag("sink-throw", { x: 90, ms: 60 });
  t.sees("1 thrown");

  t.click("sink-trash");
  t.click("sink-trash");
  t.sees("Trash is empty");
  t.click("sink-put-back");
  t.sees("38 items");

  t.drag("sink-cell-0", { to: "sink-cell-5" });
  t.sees("Sum 395 · Count 4");
  t.key("Backspace");
  t.sees("Sum 0 · Count 0");
  t.click("sink-cells-undo");
  t.sees("Sum 395 · Count 4");

  t.click("sink-track-album-gull");
  t.wait(3);
  t.sees("0:03 / 3:07");
});

test("Bento story: a dragged row stays where it was put", (t) => {
  t.do("router.push", { path: "/story/bento-layout" });
  t.drag("1. Foundations", { to: "3. Primitives" });
  t.equal((t.engine.state["story-state"] as any).order, ["2. Behaviors", "3. Primitives", "1. Foundations", "4. Screens"]);
});

test("Kitchen Sink note: Undo and Redo go through what was typed", (t) => {
  const note = () => (t.engine.state["sink-state"] as any).note;
  const first = note();
  t.type("Saturday Checklist", "Buy milk");
  t.equal(note(), "Buy milk");
  t.press("Undo (3)");
  t.equal(note(), first);
  t.press("Redo (1)");
  t.equal(note(), "Buy milk");
});

test("Download says what it downloaded", (t) => {
  t.press("Download FLAC, 412 MB");
  t.sees("FLAC downloaded");
});
