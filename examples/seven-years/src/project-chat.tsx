// Faithful Seven Years `01-ProjectChat` (Launch Pad) 3-pane desktop screen in Doomed.
import { choice, feature, flag, list, Stack, text } from "doomed";
import { CardsPane } from "./cards-pane";
import { ChatPane } from "./chat-pane";
import type { CardStatus } from "./project-data";
import { WorkspaceSidebar } from "./sidebar";

export const LaunchPad = feature("launchPad", {
  state: {
    activePlace: text("launch-pad"),
    rightTab: choice(["cards", "prs", "library"] as const, "cards"),
    viewMode: choice(["list", "columns"] as const, "list"),
    mergedLp14: flag(false),
    showEmptyStates: flag(false),
    pickedEmptyState: text(""),
    selectedCard: text(""),
    showNeeds: flag(true),
    showWorking: flag(true),
    showQueued: flag(true),
    showDone: flag(false),
    showBoard: flag(true),
    searching: flag(false),
    query: text(""),
    onlyBots: flag(false),
    invited: flag(false),
    draft: text(""),
    sentMessages: list(text()),
  },
  actions: {
    navigate: {
      input: { place: text() },
      run(state, { place }) {
        state.activePlace = place;
      },
    },
    selectRightTab: {
      input: { tab: choice(["cards", "prs", "library"] as const) },
      run(state, { tab }) {
        state.rightTab = tab;
      },
    },
    setViewMode: {
      input: { mode: choice(["list", "columns"] as const) },
      run(state, { mode }) {
        state.viewMode = mode;
      },
    },
    mergeLp14: {
      run(state) {
        state.mergedLp14 = true;
      },
    },
    toggleEmptyStates: {
      run(state) {
        state.showEmptyStates = !state.showEmptyStates;
        if (state.showEmptyStates) state.selectedCard = "LP-9";
      },
    },
    pickEmptyState: {
      input: { id: text() },
      run(state, { id }) {
        state.pickedEmptyState = id;
      },
    },
    selectCard: {
      input: { id: text() },
      run(state, { id }) {
        state.selectedCard = state.selectedCard === id ? "" : id;
      },
    },
    toggleGroup: {
      input: { group: choice(["needs", "working", "queued", "done"] as const) },
      run(state, { group }: { group: CardStatus }) {
        if (group === "needs") state.showNeeds = !state.showNeeds;
        else if (group === "working") state.showWorking = !state.showWorking;
        else if (group === "queued") state.showQueued = !state.showQueued;
        else state.showDone = !state.showDone;
      },
    },
    toggleBoard: {
      run(state) {
        state.showBoard = !state.showBoard;
      },
    },
    toggleSearch: {
      run(state) {
        state.searching = !state.searching;
        state.query = "";
        state.rightTab = "cards";
      },
    },
    search: {
      input: { value: text() },
      run(state, { value }) {
        state.query = value;
      },
    },
    toggleOnlyBots: {
      run(state) {
        state.onlyBots = !state.onlyBots;
        state.rightTab = "cards";
      },
    },
    invite: {
      run(state, _input, { ui }) {
        state.invited = true;
        ui.copy("https://sevenyears.example/join/launch-pad");
      },
    },
    setDraft: {
      input: { value: text() },
      run(state, { value }) {
        state.draft = value;
      },
    },
    send: {
      run(state) {
        const body = state.draft.trim();
        if (!body) return;
        state.sentMessages.push(body);
        state.draft = "";
      },
    },
  },
  checks: {
    noBlankSentMessages: (state) => state.sentMessages.every((m) => m.trim().length > 0),
    validTab: (state) => state.rightTab === "cards" || state.rightTab === "prs" || state.rightTab === "library",
  },
  view(state, actions) {
    return (
      <Stack direction="row" gap="none" divided height="fill" label="Acme Studio — Launch Pad">
        <WorkspaceSidebar
          activePlace={state.activePlace}
          inboxCount={state.mergedLp14 ? 2 : 3}
          changesCount={state.mergedLp14 ? 0 : 1}
          onNavigate={(place) => actions.navigate({ place })}
        />
        <ChatPane
          mergedLp14={state.mergedLp14}
          showEmptyStates={state.showEmptyStates}
          pickedEmptyState={state.pickedEmptyState}
          draft={state.draft}
          sentMessages={state.sentMessages}
          onSeeEmptyStates={() => actions.toggleEmptyStates()}
          onPickEmptyState={(id) => actions.pickEmptyState({ id })}
          onMergeLp14={() => actions.mergeLp14()}
          onDraftChange={(value) => actions.setDraft({ value })}
          onSend={() => actions.send()}
          onNewTab={() => actions.navigate({ place: "launch-pad" })}
          invited={state.invited}
          showBoard={state.showBoard}
          onInvite={() => actions.invite()}
          onToggleBoard={() => actions.toggleBoard()}
        />
        {state.showBoard && <CardsPane
          rightTab={state.rightTab}
          viewMode={state.viewMode}
          mergedLp14={state.mergedLp14}
          selectedCard={state.selectedCard}
          showNeeds={state.showNeeds}
          showWorking={state.showWorking}
          showQueued={state.showQueued}
          showDone={state.showDone}
          onSelectTab={(tab) => actions.selectRightTab({ tab })}
          onSetViewMode={(mode) => actions.setViewMode({ mode })}
          onSelectCard={(id) => actions.selectCard({ id })}
          onToggleGroup={(group) => actions.toggleGroup({ group })}
          searching={state.searching}
          query={state.query}
          onlyBots={state.onlyBots}
          onToggleSearch={() => actions.toggleSearch()}
          onSearch={(value) => actions.search({ value })}
          onToggleOnlyBots={() => actions.toggleOnlyBots()}
          onTogglePane={() => actions.toggleBoard()}
        />}
      </Stack>
    );
  },
});
