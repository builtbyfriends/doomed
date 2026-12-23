import { createAgent } from "doomed";
import { test } from "doomed/test";

test("Components -> Features -> Screens flow: add task, change priority via defineInteraction, navigate to settings, and pass audit", (t) => {
  t.sees("Ship deterministic gesture arena");
  t.audit({ width: 920, height: 760 });

  // Add a task and verify Toaster appears
  t.type("New Task", "Verify WebMCP bridge");
  t.press("Add Task");
  t.sees("Verify WebMCP bridge");
  t.sees("Created Verify WebMCP bridge");

  // Open custom defineInteraction PriorityPicker and change priority
  t.interact("priority-picker:active-priority", "toggle", { current: "medium" });
  t.press("Urgent");
  t.sees("urgent", "Selected Task");

  // Navigate to Settings screen and verify primitives + audit
  t.press("Settings");
  t.sees("Workspace Settings");
  t.audit({ width: 920, height: 760 });
  t.press("Increase Sprint Capacity");
  t.sees("16");
  t.press("View Shortcuts");
  t.sees("Keyboard Shortcuts");

  // Runtime createAgent snapshot & query work end-to-end
  const agent = createAgent(t.engine);
  const snap = agent.snapshot();
  t.equal(snap.route?.screen, "settings");
  t.equal(agent.query({ text: "Auto Save" }).length > 0, true);
});
