import { createAgent } from "doomed";
import { test } from "doomed/test";

const SIZE = { width: 1080, height: 680 };

test("A new task opens, gets a priority, and moves to Done", (t) => {
  t.press("Pick a range of dates, Medium, Jun 19, 3");
  t.audit(SIZE);
  t.type("New task", "Check the bridge");
  t.press("Add");
  t.sees("Check the bridge", "Open task");
  t.sees("Added “Check the bridge”");

  t.interact("priority-picker:priority", "toggle", { current: "medium" });
  t.press("Urgent");
  t.sees("Priority: Urgent", "Open task");
  t.audit(SIZE);

  t.press("Mark as done");
  t.seesNo("Check the bridge", "Task list");
  t.choose("Show", "Done");
  t.sees("Check the bridge", "Task list");
});

test("A project shows only its tasks, and a new task goes there", (t) => {
  t.press("Docs");
  t.sees("Write the focus guide");
  t.seesNo("Keep the browser history");
  t.type("New task", "Name the chapters");
  t.press("Add");
  t.press("Runtime");
  t.seesNo("Name the chapters", "Task list");
});

test("The settings change what the list says", (t) => {
  t.sees("14 of 15 points in this sprint");
  t.press("Settings");
  t.audit(SIZE);
  t.press("Decrease Points in a sprint");
  t.press("Decrease Points in a sprint");
  t.press("Keyboard shortcuts");
  t.sees("Find a task");
  t.audit(SIZE);

  const agent = createAgent(t.engine);
  t.equal(agent.snapshot().route?.screen, "settings");
  t.press("Tasks");
  t.sees("1 point too many for this sprint");
});
