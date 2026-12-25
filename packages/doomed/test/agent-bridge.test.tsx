// An agent in the open page: it stops at the first step that fails, can't read private values, and gets short replies.
import { describe, expect, test } from "bun:test";
import { app, createAgent, Dialog, feature, flag, Input, Press, secret, Select, Stack, Surface, Text, text, registerWebMcpTools } from "../src";
import { Engine } from "@doomed/ui/engine";

const ROWS = Array.from({ length: 400 }, (_, index) => `Row ${index}`);

const Shop = feature("shop", {
  state: { name: text(""), card: secret(""), cvc: secret(""), token: text(""), country: text(""), note: text("tip"), paid: flag(false), asks: flag(false), gone: flag(false) },
  actions: {
    fill: { input: { field: text(), to: text() }, run: (s: any, { field, to }) => { s[field] = to; } },
    pay: { run: (s) => { s.paid = true; } },
    ask: { input: { open: flag() }, run: (s, { open }) => { s.asks = open; } },
    remove: { run: (s) => { s.gone = true; s.asks = false; } },
    breaks: { run: () => { throw new Error("The server said no"); } },
  },
  view: (s, a) => (
    <Stack gap="sm">
      <Input label="Name" value={s.name} onChange={(to) => a.fill({ field: "name", to })} />
      <Input label="Card number" value={s.card} onChange={(to) => a.fill({ field: "card", to })} />
      <Input label="CVC" value={s.cvc} onChange={(to) => a.fill({ field: "cvc", to })} />
      <Input label="Access key" hideFromAgents value={s.token} onChange={(to) => a.fill({ field: "token", to })} />
      <Input label="Password hint" hideFromAgents={false} value={s.note} onChange={(to) => a.fill({ field: "note", to })} />
      <Select id="country" label="Country" value={s.country} options={[{ value: "pt", label: "Portugal" }, { value: "jp", label: "Japan" }]} onChange={(to) => a.fill({ field: "country", to })} />
      <Press label="Pay now" onPress={() => a.pay()} />
      <Press label="Sync" onPress={() => a.breaks()} />
      <Press label="Delete" onPress={() => a.ask({ open: true })} />
      <Surface label="First"><Press label="Edit" onPress={() => a.fill({ field: "name", to: "first" })} /></Surface>
      <Surface label="Second"><Press label="Edit" onPress={() => a.fill({ field: "name", to: "second" })} /></Surface>
      <Dialog id="sure" title="Are you sure?" open={s.asks} onDismiss={() => a.ask({ open: false })}>
        <Press label="Delete it" onPress={() => a.remove()} />
      </Dialog>
      {ROWS.map((row) => <Press key={row} label={row} onPress={() => {}} />)}
      <Text>{s.paid ? "Paid" : "Not paid"}</Text>
    </Stack>
  ),
});

const start = () => {
  const engine = new Engine(app({ title: "Shop", features: [Shop], view: () => <Shop /> }));
  const agent = createAgent(engine);
  const tools = new Map<string, any>();
  registerWebMcpTools(agent, { registerTool: (tool) => void tools.set(tool.name, tool) });
  return { agent, state: engine.state.shop, run: (name: string, input: any = {}) => tools.get(name).execute(input) };
};

describe("steps", () => {
  test("the steps after a failed one don't run", () => {
    const { agent, state } = start();
    const results = agent.act([
      { type: "type", label: "Name", text: "Maya" },
      { type: "type", label: "Billing address", text: "Lisbon" },
      { type: "press", label: "Pay now" },
    ]);
    expect(results.map(({ ok }) => ok)).toEqual([true, false, false]);
    expect(results[2]).toMatchObject({ skipped: true, error: "Not run, because step 2 failed" });
    expect(state).toMatchObject({ name: "Maya", paid: false });
  });

  test("a step whose action fails is a failed step", () => {
    const { agent, state } = start();
    const [sync] = agent.act([{ type: "press", label: "Sync" }, { type: "press", label: "Pay now" }]);
    expect(sync).toMatchObject({ ok: false });
    expect(sync!.error).toContain("The server said no");
    expect(state.paid).toBe(false);
  });

  test("a wrong label gets the labels that are there, the closest first", () => {
    const [result] = start().agent.act({ type: "type", label: "card", text: "1" , id: undefined });
    expect(result!.ok).toBe(true);
    const [none] = start().agent.act({ type: "type", label: "Cardholder", text: "1" });
    expect(none!.error).toContain('No control is labeled "Cardholder". Labels: ');
    expect(none!.error).toContain("Card number");
    expect(none!.error!.length).toBeLessThan(800);
  });

  test("a label that several controls have needs a group or a number", () => {
    const { agent, state } = start();
    expect(agent.act({ type: "press", label: "Edit" })[0]!.error).toBe('2 have the label "Edit". Say which with `within`, `nth` or `id`');
    expect(agent.act({ type: "press", label: "Edit", within: "Second" })[0]!.ok).toBe(true);
    expect(state.name).toBe("second");
    expect(agent.act({ type: "press", label: "Edit", nth: 1 })[0]!.ok).toBe(true);
    expect(state.name).toBe("first");
    expect(agent.act({ type: "press", label: "Row 3" })[0]!.ok).toBe(true);
    expect(agent.act({ type: "press", label: "row 39" })[0]!.error).toContain("11 have");
  });

  test("nothing behind an open dialog can be used", () => {
    const { agent, state } = start();
    expect(agent.act({ type: "press", label: "Delete it" })[0]!.ok).toBe(false);
    const results = agent.act([{ type: "press", label: "Delete" }, { type: "press", label: "Pay now" }]);
    expect(results.map(({ ok }) => ok)).toEqual([true, false]);
    expect(results[1]!.error).toContain('"Are you sure?" is open');
    expect(agent.query({ name: "Pay now" })).toEqual([]);
    expect(agent.act([{ type: "press", label: "Delete it" }, { type: "press", label: "Pay now" }]).every(({ ok }) => ok)).toBe(true);
    expect(state).toMatchObject({ gone: true, paid: true });
  });

  test("`choose` works on a Select", () => {
    const { agent, state } = start();
    expect(agent.act({ type: "choose", label: "Country", value: "Japan" })[0]).toMatchObject({ ok: true });
    expect(state.country).toBe("jp");
    expect(agent.act({ type: "choose", label: "Country", value: "pt" })[0]).toMatchObject({ ok: true });
    expect(state.country).toBe("pt");
    expect(agent.act({ type: "choose", label: "Country", value: "Peru" })[0]!.error).toBe('Option "Peru" not found. Options: Portugal, Japan');
    expect(agent.act({ type: "press", label: "Pay now" })[0]!.ok).toBe(true);
  });
});

test("an agent can't read a card number, a CVC or a value that the app hides", () => {
  const { agent, state, run } = start();
  agent.act([
    { type: "type", label: "Card number", text: "4242 4242 4242 4242" },
    { type: "type", label: "CVC", text: "987" },
    { type: "type", label: "Access key", text: "key-123" },
  ]);
  expect(state.card).toBe("4242 4242 4242 4242");
  const controls = agent.snapshot().controls;
  for (const label of ["Card number", "CVC", "Access key"]) expect(controls.find((control) => control.label === label)!.value).toBe("[redacted]");
  expect(controls.find(({ label }) => label === "Password hint")!.value).toBe("tip");
  expect(agent.query({ text: "4242" })).toEqual([]);
  const said = JSON.stringify([agent.snapshot().controls, agent.query({ text: "c" }), run("doomed_snapshot"), run("doomed_act", { steps: [{ type: "press", label: "Pay now" }] })]);
  expect(said).not.toContain("4242");
  expect(said).not.toContain("987");
});

describe("replies", () => {
  test("`doomed_act` says what changed, not the whole screen", () => {
    const reply = start().run("doomed_act", { steps: [{ type: "press", label: "Pay now" }] });
    expect(reply.results).toEqual([{ ok: true }]);
    expect(reply.changes.added.join("\n")).toContain("- Paid");
    expect(reply.changes.removed.join("\n")).toContain("- Not paid");
    expect(JSON.stringify(reply).length).toBeLessThan(1_500);
  });

  test("a long screen is cut, and says how to read the rest", () => {
    const { run } = start();
    const all = run("doomed_snapshot");
    expect(all.controls.length).toBe(100);
    expect(all.more.join("\n")).toContain("100 of 411 controls");
    expect(all.markdown.length).toBeLessThan(13_000);
    const group = run("doomed_snapshot", { within: "Second" });
    expect(group.controls.map(({ label }: any) => label)).toEqual(["Edit"]);
    expect(group.more).toBeUndefined();
    const found = run("doomed_query", { text: "row" });
    expect(found.matches.length).toBe(50);
    expect(found.total).toBe(400);
  });
});
