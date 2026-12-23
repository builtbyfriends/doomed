// IBM Carbon v11 UI Shell: full-width global header bar + left side navigation rail + workspace pane.
import { Badge, Divider, Icon, Press, Stack, Surface, Text, choice, feature, text } from "doomed";
import { Bridge } from "./bridge";
import { Bundles } from "./bundles";
import { isAttentionState, shortSha } from "./components/helpers";
import { TrainPane } from "./components/train-pane";
import { veinSync } from "./sync";

const VIEWS = ["train", "bundles", "quarantine", "bridge"] as const;
type ViewId = (typeof VIEWS)[number];

export const Shell = feature("shell", {
  sync: veinSync,
  uses: { Bundles, Bridge },
  state: {
    view: choice(VIEWS, "train"),
  },
  actions: {
    navigate: {
      input: { view: choice(VIEWS) },
      run: (s, { view }, { uses }) => {
        s.view = view;
        if (view === "quarantine") uses.Bundles.actions.setFilter({ filter: "Alerts" });
        else if (view === "bundles") uses.Bundles.actions.setFilter({ filter: "All" });
      },
    },
    inspectDomain: {
      input: { domain: text() },
      run: (s, { domain }, { uses }) => {
        s.view = "bundles";
        uses.Bundles.actions.setDomain({ domain });
        uses.Bundles.actions.setFilter({ filter: "All" });
      },
    },
    runTick: {
      run: (_s, _, { uid, mutate }) => {
        mutate.runTick({ id: `tick_${uid()}` });
      },
    },
    refresh: {
      run: (_s, _, { mutate }) => {
        mutate.requestRefresh({});
      },
    },
    toggleTheme: {
      run: (_s, _, { ui }) => {
        ui.setTheme(ui.theme === "dark" ? "light" : "dark");
      },
    },
  },
  shortcuts: {
    "mod+t": (_s, a) => a.runTick(),
    "mod+r": (_s, a) => a.refresh(),
  },
  checks: {
    "active view is valid": (s) => VIEWS.includes(s.view),
  },
  view: (s, a, db) => {
    const domains = db.domains.all();
    const bundles = db.bundles.all();
    const receipts = db.receipts.all();
    const ticks = db.ticks.all();
    const meta = db.serverMeta.get("primary");

    let admitted = 0;
    let verified = 0;
    let quarantined = 0;
    let fixForward = 0;
    let needsHil = 0;
    let attentionCount = 0;
    for (const b of bundles) {
      if (b.state === "admitted" || b.state === "re_queued") admitted++;
      else if (b.state === "verified") verified++;
      else if (b.state === "quarantined" || b.state === "fixing") quarantined++;
      else if (b.state === "fix_forward") fixForward++;
      else if (b.state === "needs_hil") needsHil++;
      if (isAttentionState(b.state)) attentionCount++;
    }

    const navItem = (id: ViewId, label: string, icon: "board" | "pr" | "inbox" | "columns", count?: number) => {
      const active = s.view === id;
      const urgent = id === "quarantine" && (count ?? 0) > 0;
      return (
        <Press
          label={label}
          variant="ghost"
          compact
          selected={active}
          color={urgent ? "danger" : undefined}
          onPress={() => a.navigate({ view: id })}
        >
          <Stack
            direction="row"
            align="center"
            start={
              <Stack direction="row" gap="sm" align="center">
                <Icon name={icon} size={16} color={active ? "text" : urgent ? "danger" : "muted"} />
                <Text size="sm" weight={active ? "bold" : "regular"} color={active ? "text" : "muted"}>{label}</Text>
              </Stack>
            }
            end={count !== undefined && count > 0 ? <Badge label={String(count)} color={urgent ? "danger" : "info"} /> : null}
          />
        </Press>
      );
    };

    const viewTitles: Record<ViewId, string> = {
      train: "Train Overview",
      bundles: "ChangeBundles & Receipts",
      quarantine: "Quarantine & HIL Queue",
      bridge: "Doomed Bridge & Incidents",
    };

    const healthColor = db.sync.status === "offline" ? "warning" : meta?.health === "ok" ? "success" : "danger";
    const healthText =
      db.sync.status === "offline" ? `Offline (${db.sync.pendingCount})` : meta?.health === "ok" ? "Vein Live" : "Degraded";

    return (
      <Stack height="fill" gap="none" label="Vein Control Plane">
        {/* Carbon UI Shell: Full-width persistent global header */}
        <Surface color="surfaceLow" padding="sm" radius="none" border="strong" label="Carbon Global Header">
          <Stack
            direction="row"
            align="center"
            start={
              <Stack direction="row" gap="md" align="center">
                <Stack direction="row" gap="xs" align="center">
                  <Text size="md" weight="bold">VEIN</Text>
                  <Text size="sm" color="muted">Control Plane</Text>
                </Stack>
                <Badge label="Carbon v11 · Blood" color="info" />
                <Text size="sm" role="heading">{viewTitles[s.view]}</Text>
              </Stack>
            }
            end={
              <Stack direction="row" gap="sm" align="center">
                <Stack direction="row" gap="xs" align="center">
                  <Icon name="dot" size={12} color={healthColor} />
                  <Text size="xs" color="muted">{healthText}</Text>
                </Stack>
                <Press label="Toggle Theme" variant="outline" onPress={() => a.toggleTheme()}>Light/Dark</Press>
                <Press label="Refresh Vein" variant="outline" onPress={() => a.refresh()} />
                <Press label="Tick Train" color="accent" onPress={() => a.runTick()} />
              </Stack>
            }
          />
        </Surface>

        {/* Carbon UI Shell Body: Left side-nav rail + Main workspace */}
        <Stack direction="row" height="fill" gap="none" label="Shell Workspace">
          <Surface color="surfaceLow" width="sidebar" height="fill" padding="sm" radius="none" label="Sidebar">
            <Stack
              height="fill"
              gap="md"
              end={
                <Stack gap="xs" label="Endpoint Footer">
                  <Divider />
                  <Text size="xs" weight="bold" color="muted">ENDPOINT</Text>
                  <Text size="xs" mono color="text" truncate>
                    {(meta?.serverUrl ?? "https://vein.buildwithfriends.dev").replace(/^https?:\/\//, "")}
                  </Text>
                  <Text size="xs" color="muted" truncate>{meta?.engine ?? "vein-live-git-ssh-bsqlite"}</Text>
                </Stack>
              }
            >
              <Stack gap="xs" label="Primary Navigation">
                <Text size="xs" color="muted" weight="bold">NAVIGATION</Text>
                {navItem("train", "Train", "board")}
                {navItem("bundles", "Bundles", "pr", bundles.length)}
                {navItem("quarantine", "Quarantine & HIL", "inbox", attentionCount)}
                {navItem("bridge", "Bridge & Incidents", "columns")}
              </Stack>

              <Divider />

              <Stack gap="xs" label="Domain Quick Filters">
                <Text size="xs" color="muted" weight="bold">DOMAINS (LKGR)</Text>
                {domains.map((dom) => (
                  <Press
                    key={dom.id}
                    label={`Domain ${dom.name} sidebar`}
                    variant="ghost"
                    compact
                    onPress={() => a.inspectDomain({ domain: dom.id })}
                  >
                    <Stack
                      direction="row"
                      align="center"
                      start={<Text size="sm">{dom.name}</Text>}
                      end={<Text size="xs" mono color="muted">{shortSha(dom.lkgrSha)}</Text>}
                    />
                  </Press>
                ))}
              </Stack>
            </Stack>
          </Surface>

          <Stack width="fill" height="fill" label="Active Screen">
            {s.view === "train" && (
              <TrainPane
                domains={domains}
                ticks={ticks}
                counts={{ totalBundles: bundles.length, admitted, verified, quarantined, fixForward, needsHil, receipts: receipts.length }}
                onSelectDomain={(domain) => a.inspectDomain({ domain })}
                onRunTick={() => a.runTick()}
              />
            )}
            {(s.view === "bundles" || s.view === "quarantine") && <Bundles />}
            {s.view === "bridge" && <Bridge />}
          </Stack>
        </Stack>
      </Stack>
    );
  },
});
