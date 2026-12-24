// A week to draw on: drag to add a plan, to move it, or to stretch it.
import { Canvas, choice, feature, type KeyEvent, list, number, Pad, record, Scroll, Stack, text, Text } from "doomed";
import { clock, dayAt, DAYS, dayX, drawWeek, END, HEIGHT, LENGTH, LONG, planAt, PLANS, START, STEP, timeAt, WIDTH } from "./week";

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export const WeekSpans = feature("studio-week", {
  state: {
    plans: { ...list(record({ id: text(), title: text(), day: number(), start: number(), end: number(), color: number() })), first: PLANS },
    picked: text(""),
    held: choice(["none", "all", "start", "end", "new"]),
    /** The time between the start of the plan and the pointer. */
    grip: number(0),
    made: number(0),
  },
  actions: {
    grab: {
      input: { x: number(), y: number() },
      run: (s, { x, y }) => {
        const hit = planAt(s.plans, x, y);
        if (hit) {
          s.held = hit.part;
          s.picked = hit.plan.id;
          s.grip = timeAt(y) - hit.plan.start;
          return;
        }
        const start = Math.min(timeAt(y), END - LENGTH.first);
        s.picked = `focus-${++s.made}`;
        s.held = "new";
        s.plans.push({ id: s.picked, title: "Focus time", day: dayAt(x), start, end: start + LENGTH.first, color: 0x8a6d1a });
      },
    },
    drag: {
      input: { x: number(), y: number() },
      run: (s, { x, y }) => {
        const plan = s.plans.find(({ id }) => id === s.picked);
        if (!plan) return;
        const at = timeAt(y);
        if (s.held === "all") {
          const length = plan.end - plan.start;
          plan.day = dayAt(x);
          plan.start = clamp(at - s.grip, START, END - length);
          plan.end = plan.start + length;
        } else if (s.held === "start") plan.start = clamp(at, Math.max(START, plan.end - LENGTH.max), plan.end - LENGTH.min);
        else if (s.held === "end" || at > plan.start + LENGTH.min) plan.end = clamp(at, plan.start + LENGTH.min, Math.min(END, plan.start + LENGTH.max));
      },
    },
    drop: { run: (s) => { s.held = "none"; } },
    next: { input: { by: number() }, run: (s, { by }) => { s.picked = s.plans.at((s.plans.findIndex(({ id }) => id === s.picked) + by) % s.plans.length)?.id ?? ""; } },
    nudge: {
      input: { days: number(), time: number(), length: number() },
      run: (s, { days, time, length }) => {
        const plan = s.plans.find(({ id }) => id === s.picked);
        if (!plan) return;
        const long = clamp(plan.end - plan.start + length, LENGTH.min, Math.min(LENGTH.max, END - plan.start));
        plan.day = clamp(plan.day + days, 0, DAYS.length - 1);
        plan.start = clamp(plan.start + time, START, END - long);
        plan.end = plan.start + long;
      },
    },
    remove: { run: (s) => { s.plans = s.plans.filter(({ id }) => id !== s.picked); s.picked = ""; } },
  },
  checks: { "plans are in the day": (s) => s.plans.every((p) => p.start >= START && p.end <= END && p.end - p.start >= LENGTH.min) },
  view: (s, a) => {
    const plan = s.plans.find(({ id }) => id === s.picked);
    const onKey = (e: KeyEvent) => {
      const down = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      const right = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (plan && (down || right)) a.nudge({ days: right, time: e.shift ? 0 : down * STEP, length: e.shift ? down * STEP : 0 });
      else if (e.key === "Enter" || down) a.next({ by: 1 });
      else if (plan && (e.key === "Backspace" || e.key === "Delete")) a.remove();
      else return;
      return true;
    };
    return (
      <Stack gap="xs">
        <Stack
          direction="row"
          align="center"
          start={<Text size="sm" weight="medium">November 2 – 6</Text>}
          end={<Text size="xs" color="muted" role="status">{plan ? `${plan.title}, ${LONG[plan.day]} ${clock(plan.start)}–${clock(plan.end)}` : "Drag on a day to add"}</Text>}
        />
        <Stack align="center">
          <Canvas plain label="Days" width={WIDTH} height={18} shapes={DAYS.map((day, i) => ({ x: dayX(i), y: 0, text: `${day} ${i + 2}`, size: "xs", color: "muted" }))} />
        </Stack>
        <Scroll label="Hours" maxHeight={176} scrollTop={24}>
          <Pad
            id="week"
            label={plan ? `Plans of the week, ${plan.title}, ${LONG[plan.day]} ${clock(plan.start)}` : "Plans of the week"}
            width={WIDTH}
            height={HEIGHT}
            shapes={drawWeek(s.plans, s.picked)}
            onStart={({ x, y }) => a.grab({ x, y })}
            onMove={({ x, y }) => a.drag({ x, y })}
            onEnd={() => a.drop()}
            onKey={onKey}
          />
        </Scroll>
      </Stack>
    );
  },
});
