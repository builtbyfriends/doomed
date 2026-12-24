// The cards with a real pointer and real keys.
import { test } from "doomed/test";

test("A card goes to the other column by the pointer, and back by the keys", (t) => {
  t.drag("Export app icons", { to: "Fix nav kerning" });
  t.sees("Export app icons", "This week");
  t.key("alt+ArrowLeft");
  t.sees("Export app icons", "Backlog");
  t.equal(t.focused, "Export app icons");
});

test("Only a long hold deletes the project", (t) => {
  t.drag("hold-delete", { x: 0, ms: 0, hold: () => t.wait(0.4) });
  t.sees("Keep holding to delete.");
  t.drag("hold-delete", { x: 0, ms: 0, hold: () => t.wait(1.5) });
  t.sees("Project deleted.");
  t.equal(t.focused, "Undo");
  t.key("Enter");
  t.sees("Press and hold.");
});

test("Guests go up while the button is held", (t) => {
  t.click("Add guest");
  t.sees("95 spots left");
  t.drag("Add guest", { x: 0, ms: 0, hold: () => t.wait(12) });
  t.sees("Venue full");
});

test("The alarm wheel stops on an hour", (t) => {
  t.click("pick-0");
  t.key("Home");
  t.key("ArrowDown");
  t.wait(1);
  t.sees("Wake up at 2:");
});

test("Half stars, by a click and the arrows", (t) => {
  t.click("rate-overall");
  t.sees("Fair");
  t.key("End");
  t.sees("Superb");
});

test("The page follows the brand color", (t) => {
  t.type("Brand color", "#30a46c");
  t.equal((t.engine.state as any)["forms-brand-color"].brand, "#30a46c");
  t.click("brand-swatch-#0090ff");
  t.equal((t.engine.state as any)["forms-brand-color"].brand, "#0090ff");
});

test("A row in the outline takes what is under it along", (t) => {
  t.click("outline-footer");
  t.key("alt+ArrowUp");
  t.key("alt+ArrowUp");
  t.key("alt+ArrowUp");
  t.equal((t.engine.state as any)["motion-outline"].rows.slice(0, 2).map((row: { id: string }) => row.id), ["footer", "legal"]);
});

test("The invite dialog takes the focus, and gives it back on Escape", (t) => {
  t.click("Invite people");
  t.sees("They can deploy every Helix project.");
  t.key("Escape");
  t.seesNo("They can deploy every Helix project.");
  t.equal(t.focused, "Invite people");
});
