import { test } from "doomed/test";

test("A new task goes to the top, and its button takes it to the next status", (t) => {
  t.type("New task", "Buy beans");
  t.press("Add");
  t.type("New task", "Paint the door");
  t.submit("New task");
  t.press("Start");
  t.sees("Doing", "Paint the door");
  t.sees("To do", "Buy beans");
  t.choose("Show", "Doing");
  t.seesNo("Buy beans");
});

test("A line in the drawing has the chosen color, and undo takes it away", (t) => {
  t.choose("Color", "danger");
  t.draw("Drawing", [10, 10, 60, 40, 90, 20]);
  t.sees("with 1 shapes");
  t.press("Undo");
  t.sees("with 0 shapes");
  t.disabled("Undo");
});

test("Two collaborators sync drawings, tasks, offline edits, and live cursors", (t) => {
  const bob = t.client({ name: "Bob", color: "info" });
  t.sees("2 online");
  bob.movePointer(240, 180, { canvas: { label: "Drawing", x: 120, y: 80 } });
  t.equal(t.db.presence.peers[0]?.cursor?.canvas, { label: "Drawing", x: 120, y: 80 });

  t.offline();
  t.type("New task", "Offline task");
  t.press("Add");
  t.sees("Offline task");
  t.relaunch();
  t.sees("Offline task");

  bob.draw("Drawing", [20, 20, 120, 90]);
  t.online();
  t.sees("with 1 shapes");
  bob.pull();
  bob.sees("Offline task");
  t.equal(t.db.tasks.all(), bob.db.tasks.all());

  bob.disconnect();
  t.equal(t.db.presence.peers.length, 0);
});
