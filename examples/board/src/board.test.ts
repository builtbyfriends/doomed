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
