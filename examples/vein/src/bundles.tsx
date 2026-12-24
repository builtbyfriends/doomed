// The list of changes, and the one that is open.
import { Choice, EmptyState, Icon, Input, ListRow, Scroll, Stack, Surface, Text, choice, optional, text, feature } from "doomed";
import { BundleDetailPane } from "./components/bundle-detail";
import { isAttentionState, STATES } from "./components/helpers";
import { veinSync, type QuarantineActionName } from "./sync";

const FILTER_OPTIONS = ["All", "Attention", "Waiting", "Verified"] as const;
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
    showOnly: {
      input: { domain: text(), filter: choice(FILTER_OPTIONS) },
      run: (s, { domain, filter }) => {
        s.domainFilter = domain;
        s.filter = filter;
        s.query = "";
        s.selectedId = null;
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
        id: text(),
      },
      run: (s, { action, id }, { db, mutate }) => {
        if (!db.bundles.has(id)) return;
        s.selectedId = id;
        mutate.transitionBundle({ bundleId: id, action: action as QuarantineActionName, note: s.note.trim() });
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
    "The open change is on the list": (s, db) => s.selectedId === null || db.bundles.has(s.selectedId),
      },
  view: (s, a, db) => {
    const q = s.query.trim().toLowerCase();
    const allBundles = db.bundles.all();
    const visible = allBundles.filter((b) => {
      if (s.domainFilter !== "all" && b.domain !== s.domainFilter) return false;
      if (s.filter === "Attention" && !isAttentionState(b.state)) return false;
      if (s.filter === "Verified" && b.state !== "verified") return false;
      if (s.filter === "Waiting" && b.state !== "admitted" && b.state !== "re_queued") return false;
      if (q) {
        const hay = `${b.id} ${b.commitSha} ${b.intent} ${b.domain} ${b.author} ${b.agent} ${b.state}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const selected = visible.find((b) => b.id === s.selectedId) ?? (s.selectedId ? db.bundles.get(s.selectedId) : undefined) ?? visible[0];
    const heading = s.domainFilter === "all" ? "Changes" : (db.domains.get(s.domainFilter)?.name ?? s.domainFilter);

    return (
      <Stack direction="row" width="fill" height="fill" gap="none" divided>
        <Surface color="surface" border="none" radius="none" width="fill" maxWidth={344} height="fill" padding={{ x: "sm", y: "lg" }} label="Changes">
          <Stack gap="md" height="fill">
            <Surface border="none" padding={{ x: "sm", y: "none" }}>
              <Stack gap="md">
                <Text size="lg" role="heading">{heading}</Text>
                <Input label="Search changes" placeholder="Search" width="fill" value={s.query} onChange={(query) => a.setQuery({ query })} />
                <Choice label="Show" value={s.filter} options={[...FILTER_OPTIONS]} onChange={(filter) => a.setFilter({ filter: filter as (typeof FILTER_OPTIONS)[number] })} />
              </Stack>
            </Surface>
            <Scroll label="List of changes" height="fill" gap="xs">
              {visible.length === 0 && <EmptyState title={s.filter === "Attention" && !q ? "Nothing needs attention" : "No changes found"} />}
              {visible.map((b) => (
                <ListRow
                  key={b.id}
                  label={b.intent}
                  detail={s.domainFilter === "all" ? `${STATES[b.state].label} · ${b.domain}` : STATES[b.state].label}
                  start={<Icon name={STATES[b.state].icon} color={STATES[b.state].color ?? "muted"} />}
                  selected={selected?.id === b.id}
                  onPress={() => a.select({ id: b.id })}
                />
              ))}
            </Scroll>
          </Stack>
        </Surface>
        {selected ? (
          <BundleDetailPane
            bundle={selected}
            receipts={db.receipts.by("byBundle", selected.id)}
            activeTab={s.activeTab}
            note={s.note}
            error={s.error}
            onTabChange={(tab) => a.setTab({ tab: tab as (typeof TAB_OPTIONS)[number] })}
            onNoteChange={(note) => a.setNote({ note })}
            onTransition={(action) => a.transition({ action, id: selected.id })}
          />
        ) : (
          <Surface color="surface" border="none" radius="none" width="fill" height="fill" />
        )}
      </Stack>
    );
  },
});
