// Bundles & Quarantine Master-Detail feature: clean single-row filters + full-width search + 4-tab inspector.
import { Badge, Choice, EmptyState, Input, Press, Scroll, Stack, Surface, Text, choice, optional, text, feature } from "doomed";
import { BundleDetailPane } from "./components/bundle-detail";
import { isAttentionState, shortSha, stateLabel, stateSignal } from "./components/helpers";
import { veinSync, type QuarantineActionName } from "./sync";

const FILTER_OPTIONS = ["All", "Alerts", "Verified", "Queued"] as const;
const TAB_OPTIONS = ["overview", "receipts", "handoff", "replay"] as const;

export const Bundles = feature("bundles", {
  sync: veinSync,
  state: {
    query: text(""),
    filter: choice(FILTER_OPTIONS, "All"),
    domainFilter: text("all"),
    selectedId: optional(text()),
    activeTab: choice(TAB_OPTIONS, "overview"),
    note: text(""),
    error: text(""),
  },
  actions: {
    setQuery: {
      input: { query: text() },
      run: (s, { query }) => {
        s.query = query;
      },
    },
    setFilter: {
      input: { filter: choice(FILTER_OPTIONS) },
      run: (s, { filter }) => {
        s.filter = filter;
        s.error = "";
      },
    },
    setDomain: {
      input: { domain: text() },
      run: (s, { domain }) => {
        s.domainFilter = domain;
        s.error = "";
      },
    },
    select: {
      input: { id: text() },
      run: (s, { id }) => {
        s.selectedId = id;
        s.error = "";
        s.note = "";
      },
    },
    setTab: {
      input: { tab: choice(TAB_OPTIONS) },
      run: (s, { tab }) => {
        s.activeTab = tab;
      },
    },
    setNote: {
      input: { note: text() },
      run: (s, { note }) => {
        s.note = note;
      },
    },
    transition: {
      input: {
        action: choice(["ClaimFix", "FixPassed", "FixFailed", "EscalateHil", "ParkWaiting", "ResumeFromWait", "Abandon"] as const),
      },
      run: (s, { action }, { db, mutate }) => {
        const targetId = s.selectedId && db.bundles.has(s.selectedId) ? s.selectedId : db.bundles.all()[0]?.id;
        if (!targetId) return;
        mutate.transitionBundle({ bundleId: targetId, action: action as QuarantineActionName, note: s.note.trim() });
        s.note = "";
        s.error = "";
      },
    },
  },
  onRejected: (s, rejection) => {
    if (rejection.name === "transitionBundle") {
      s.error = rejection.error;
    }
  },
  checks: {
    "selected bundle exists when set": (s, db) => s.selectedId === null || db.bundles.has(s.selectedId),
    "active detail tab is valid": (s) => TAB_OPTIONS.includes(s.activeTab),
  },
  view: (s, a, db) => {
    const q = s.query.trim().toLowerCase();
    const allBundles = db.bundles.all();
    const visible = allBundles.filter((b) => {
      if (s.domainFilter !== "all" && b.domain !== s.domainFilter) return false;
      if (s.filter === "Alerts" && !isAttentionState(b.state)) return false;
      if (s.filter === "Verified" && b.state !== "verified") return false;
      if (s.filter === "Queued" && b.state !== "admitted" && b.state !== "re_queued") return false;
      if (q) {
        const hay = `${b.id} ${b.commitSha} ${b.intent} ${b.domain} ${b.author} ${b.agent} ${b.state}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (s.filter === "Alerts" && !q && s.domainFilter === "all" && visible.length === 0) {
      return (
        <Surface color="surfaceLow" border="none" radius="none" padding="md" width="fill" height="fill" label="Quarantine Clear">
          <Stack gap="md" width="fill">
            <EmptyState
              title="Quarantine & HIL Queue Clear"
              detail="0 bundles are quarantined, fixing, fix-forward, or waiting on human review."
              action={{ label: "View All Bundles", onPress: () => a.setFilter({ filter: "All" }) }}
            />
          </Stack>
        </Surface>
      );
    }

    const selected =
      (s.selectedId ? visible.find((b) => b.id === s.selectedId) ?? db.bundles.get(s.selectedId) : undefined) ??
      visible[0] ??
      null;
    const bundleReceipts = selected ? db.receipts.by("byBundle", selected.id) : [];

    return (
      <Stack direction="row" height="fill" gap="none" label="Bundles Workspace">
        <Surface color="surfaceLow" width="sidebar" height="fill" radius="none" padding="sm" label="Bundle Queue">
          <Stack gap="sm" height="fill">
            <Input
              label="Search bundles"
              placeholder="Search SHA, intent, author..."
              width="fill"
              value={s.query}
              onChange={(query) => a.setQuery({ query })}
            />
            <Choice
              label="State filter"
              value={s.filter}
              options={[...FILTER_OPTIONS]}
              onChange={(filter) => a.setFilter({ filter: filter as (typeof FILTER_OPTIONS)[number] })}
            />
            {s.domainFilter !== "all" && (
              <Stack direction="row" align="center" spread>
                <Badge label={`Domain: ${s.domainFilter}`} color="info" />
                <Press label="Clear domain filter" variant="ghost" compact onPress={() => a.setDomain({ domain: "all" })} />
              </Stack>
            )}
            <Scroll label="Bundle List" height="fill">
              {visible.length === 0 ? (
                <EmptyState title="No matching bundles" detail="Clear search or widen the state filter." />
              ) : (
                <Stack gap="xs" label="Filtered Bundles">
                  {visible.map((b) => {
                    const isSelected = selected?.id === b.id;
                    const rowLabel = `${shortSha(b.commitSha)} · ${b.domain}`;
                    return (
                      <Press
                        key={b.id}
                        label={rowLabel}
                        selected={isSelected}
                        onPress={() => a.select({ id: b.id })}
                      >
                        <Stack gap="xs">
                          <Stack
                            direction="row"
                            align="center"
                            start={<Text size="xs" mono weight="bold">{shortSha(b.commitSha)}</Text>}
                            end={<Badge label={stateLabel(b.state)} color={stateSignal(b.state)} />}
                          />
                          <Text size="sm" maxLines={2} color="text">{b.intent}</Text>
                          <Stack direction="row" gap="xs" align="center">
                            <Text size="xs" color="muted">{`${b.domain} · ${b.agent}`}</Text>
                            {b.irreversible && <Badge label="Irrev" color="warning" />}
                            {b.receiptDiverged && <Badge label="Div" color="danger" />}
                          </Stack>
                        </Stack>
                      </Press>
                    );
                  })}
                </Stack>
              )}
            </Scroll>
          </Stack>
        </Surface>

        <Stack width="fill" height="fill" label="Bundle Detail Container">
          <BundleDetailPane
            bundle={selected}
            receipts={bundleReceipts}
            activeTab={s.activeTab}
            note={s.note}
            error={s.error}
            onTabChange={(tab) => a.setTab({ tab: tab as (typeof TAB_OPTIONS)[number] })}
            onNoteChange={(note) => a.setNote({ note })}
            onTransition={(action) => a.transition({ action })}
          />
        </Stack>
      </Stack>
    );
  },
});
