// The sidebar, and the page next to it.
import { IconButton, ListRow, Stack, Surface, Text, choice, feature, text } from "doomed";
import { Bridge } from "./bridge";
import { Bundles } from "./bundles";
import { isAttentionState } from "./components/helpers";
import { Overview } from "./components/overview";
import { veinSync } from "./sync";

const VIEWS = ["train", "bundles", "bridge"] as const;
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
        if (view === "bundles") uses.Bundles.actions.showOnly({ domain: "all", filter: "All" });
      },
    },
    showAttention: {
      run: (s, _, { uses }) => {
        s.view = "bundles";
        uses.Bundles.actions.showOnly({ domain: "all", filter: "Attention" });
      },
    },
    inspectDomain: {
      input: { domain: text() },
      run: (s, { domain }, { uses }) => {
        s.view = "bundles";
        uses.Bundles.actions.showOnly({ domain, filter: "All" });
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
    "There is a page to show": (s) => VIEWS.includes(s.view),
  },
  view: (s, a, db, { Bundles: changes }) => {
    const domains = db.domains.all();
    const bundles = db.bundles.all();
    const attention = bundles.filter((b) => isAttentionState(b.state)).length;
    const isOffline = db.sync.status === "offline";
    const isHealthy = db.serverMeta.get("primary")?.health === "ok";
    const { domainFilter, filter } = changes.state;
    const inChanges = s.view === "bundles" && domainFilter === "all";

    return (
      <Stack direction="row" height="fill" gap="none">
        <Surface color="surfaceLow" width="sidebar" height="fill" padding="sm" label="Sidebar">
          <Stack
            gap="lg"
            height="fill"
            end={
              <ListRow
                label={isOffline ? "Offline" : isHealthy ? "Connected" : "Server has problems"}
                detail={isOffline && db.sync.pendingCount > 0 ? `${db.sync.pendingCount} not sent yet` : undefined}
                icon="dot"
                iconColor={isOffline ? "warning" : isHealthy ? "success" : "danger"}
                onPress={() => a.navigate({ view: "bridge" })}
              />
            }
          >
            <Surface color="surfaceLow" border="none" padding={{ x: "sm", y: "xs" }}>
              <Stack direction="row" align="center" start={<Text weight="bold">Vein</Text>} end={<IconButton icon="sun" label="Light or dark" ink="muted" onPress={() => a.toggleTheme()} />} />
            </Surface>
            <Stack gap="xs" label="Pages">
              <ListRow label="Overview" icon="board" selected={s.view === "train"} onPress={() => a.navigate({ view: "train" })} />
              <ListRow label="Changes" icon="pr" end={String(bundles.length)} selected={inChanges && filter !== "Attention"} onPress={() => a.navigate({ view: "bundles" })} />
              <ListRow label="Needs attention" icon="inbox" end={attention > 0 ? String(attention) : undefined} selected={inChanges && filter === "Attention"} onPress={() => a.showAttention()} />
              <ListRow label="Crashes and releases" icon="upload" selected={s.view === "bridge"} onPress={() => a.navigate({ view: "bridge" })} />
            </Stack>
            <Stack gap="xs" label="Projects in the sidebar">
              <Surface color="surfaceLow" border="none" padding={{ x: "sm", y: "xs" }}>
                <Text size="sm" color="muted">Projects</Text>
              </Surface>
              {domains.map(({ id, name }) => (
                <ListRow key={id} label={name} icon="hash" selected={s.view === "bundles" && domainFilter === id} onPress={() => a.inspectDomain({ domain: id })} />
              ))}
            </Stack>
          </Stack>
        </Surface>
        {s.view === "train" && (
          <Overview
            domains={domains}
            ticks={db.ticks.all()}
            attention={attention}
            onAttention={() => a.showAttention()}
            onProject={(domain) => a.inspectDomain({ domain })}
            onCheck={() => a.runTick()}
            onRefresh={() => a.refresh()}
          />
        )}
        {s.view === "bundles" && <Bundles />}
        {s.view === "bridge" && <Bridge />}
      </Stack>
    );
  },
});
