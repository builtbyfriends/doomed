// The cards with a real pointer and real keys.
import { type AppTest, test } from "doomed/test";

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

test("The arrows go from tab to tab, one at a time", (t) => {
  t.click("file-tokens");
  t.key("ArrowRight");
  t.equal(t.focused, "CHANGES.md");
  t.equal(stateOf(t, "drag-tabs").selected, "changelog");
});

test("Escape gives the focus back to the menu bar, also after a switch to the next menu", (t) => {
  t.click("editor-menu-trigger-file");
  t.key("ArrowRight");
  t.key("Escape");
  t.equal(t.focused, "Edit");
});

test("The frame can start next to the photos", (t) => {
  t.drag("photos", { from: { x: 0.01, y: 0.02 }, x: 150, y: 50 });
  t.equal(stateOf(t, "drag-lasso").selected, ["Dunes", "Fjord"]);
});

test("The note is ready to type in when it opens, and Escape asks first", (t) => {
  t.click("note-open");
  t.equal(t.focused, "Note");
  t.key("!");
  t.key("Escape");
  t.sees("Discard changes?");
});

test("The nights go up while the button is held", (t) => {
  t.drag("One more night", { x: 0, ms: 0, hold: () => t.wait(1.2) });
  t.equal(stateOf(t, "forms-nights").nights > 5, true);
  t.drag("One day more", { x: 0, ms: 0, hold: () => t.wait(1.2) });
  t.equal(stateOf(t, "language-nights").days > 33, true);
});

test("A date is typed in one go, and so is a time", (t) => {
  t.click("pickup-date-month");
  t.equal(stateOf(t, "forms-pickup-time").date, "2026-11-20");
  for (const key of "12242027") t.key(key);
  t.equal(stateOf(t, "forms-pickup-time").date, "2027-12-24");
  t.click("pickup-date-month");
  t.key("3");
  t.equal(t.focused, "Date day");
  t.click("pickup-time-hour");
  for (const key of "945p") t.key(key);
  t.equal(stateOf(t, "forms-pickup-time").time, "21:45");
});

test("The flight search says when no airport fits", (t) => {
  t.click("flight-to-input");
  for (const key of "zz") t.key(key);
  t.sees("No airports match.");
});

test("The amount gets its groups when the field is left", (t) => {
  t.click("Transfer amount");
  t.key("mod+a");
  for (const key of "9876,5") t.key(key);
  t.equal(stateOf(t, "language-amount").typed, "9876,5");
  t.key("Tab");
  t.equal(stateOf(t, "language-amount").typed, "9.876,5");
});

test("Space picks a layer up and puts it down, and Escape puts it back", (t) => {
  t.click("Product shot");
  for (const key of ["Escape", " ", "ArrowDown", "ArrowDown", " "]) t.key(key);
  t.equal(stateOf(t, "motion-layers").order, ["headline", "badge", "fill", "shot"]);
  t.equal(t.focused, "Product shot");
  for (const key of [" ", "ArrowUp", "Escape"]) t.key(key);
  t.equal(stateOf(t, "motion-layers").order, ["headline", "badge", "fill", "shot"]);
});

const stateOf = (t: AppTest, card: string) => (t.engine.state as Record<string, any>)[card]!;

test("The sidebar leaves half of a phone to the note", (t) => {
  t.do("drag-sidebar.fit", { room: 316 });
  t.sees("158 px");
  t.click("Hide sidebar");
  t.sees("Hidden");
  t.click("Show sidebar");
  t.sees("158 px");
  t.do("drag-sidebar.fit", { room: 700 });
  t.sees("216 px");
});
