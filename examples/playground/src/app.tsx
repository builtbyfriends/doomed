// Doomed Storybook: Interactive 5-Layer Component Workbench (Searchable Sidebar + Isolated Story Stage + Controls/Actions/Docs Addons).
import { app, CommandPalette, createRouter, feature, type Signal } from "doomed";
import { StorybookShell } from "./components/StorybookShell";
import { Architecture, AuthPrompt } from "./features/architecture";
import { Behaviors } from "./features/behaviors";
import { SinkCells } from "./features/sink-cells";
import { SinkFlow } from "./features/sink-flow";
import { SinkForms } from "./features/sink-forms";
import { SinkPlay } from "./features/sink-play";
import { SinkPlayer } from "./features/sink-player";
import { SinkState } from "./features/sink-state";
import { StoryState } from "./features/story-state";
import { Workbench } from "./features/workbench";
import {
  ArchitectureScreen,
  LoginScreen,
  NotFoundScreen,
  ProtectedScreen,
  RecordDetailScreen,
} from "./screens/ArchitectureScreens";
import {
  HomeStoryScreen,
  LegacyBehaviorsRedirect,
  LegacyControlsRedirect,
  LegacyDataRedirect,
  LegacyFormsRedirect,
  LegacyOverlaysRedirect,
  StoryDetailScreen,
} from "./screens/LayerScreens";
import { DEFAULT_STORY_ID, STORIES, STORY_BY_ID } from "./stories/catalog";
import { SinkShowcase } from "./stories/SinkShowcase";
import { StoryCanvas } from "./stories/StoryCanvas";

export const Router = createRouter({
  screens: [
    HomeStoryScreen,
    StoryDetailScreen,
    LegacyControlsRedirect,
    LegacyFormsRedirect,
    LegacyOverlaysRedirect,
    LegacyDataRedirect,
    LegacyBehaviorsRedirect,
    ArchitectureScreen,
    RecordDetailScreen,
    ProtectedScreen,
    LoginScreen,
  ],
  initial: "/",
  fallback: NotFoundScreen,
});

const Chrome = feature("chrome", {
  uses: { arch: Architecture, wb: Workbench, st: StoryState, sink: SinkState, router: Router },
  state: {},
  actions: {},
  view: (_s, _a, _db, { arch, wb, st, sink, router }) => {
    const resolved = Router.router.resolve(router.state.path, { architecture: arch.state });
    const routeName = resolved.screen?.screen ?? "not-found";
    const isStoryRoute = routeName === "home-story" || routeName === "story";
    const storyId = isStoryRoute
      ? (resolved.params.id && STORY_BY_ID[resolved.params.id] ? resolved.params.id : DEFAULT_STORY_ID)
      : "architecture";
    const activeStory = STORY_BY_ID[storyId] ?? STORY_BY_ID[DEFAULT_STORY_ID]!;

    const goStory = (id: string) => {
      wb.actions.resetKnobs();
      router.actions.push({ path: id === "architecture" ? "/architecture" : `/story/${id}` });
    };

    const orientation = wb.state.orientation === "vertical" ? "vertical" : "horizontal";
    const tone = (
      ["accent", "info", "success", "warning", "danger"].includes(wb.state.tone) ? wb.state.tone : "accent"
    ) as Signal;

    return (
      <>
        <StorybookShell
          activeStory={activeStory}
          search={wb.state.search}
          layerFilter={wb.state.layerFilter}
          preset={wb.state.preset}
          disabled={wb.state.disabled}
          multi={wb.state.multi}
          orientation={orientation}
          tone={tone}
          actionLog={wb.state.actionLog}
          copiedNotice={wb.state.copiedNotice}
          themeLabel={arch.state.theme}
          onSearch={(v) => wb.actions.setSearch({ v })}
          onLayerFilter={(v) => wb.actions.setLayerFilter({ v })}
          onSelectStory={goStory}
          onSelectPreset={(v) => wb.actions.setPreset({ v })}
          onSetDisabled={(v) => wb.actions.setDisabled({ v })}
          onSetMulti={(v) => wb.actions.setMulti({ v })}
          onSetOrientation={(v) => wb.actions.setOrientation({ v })}
          onSetTone={(v) => wb.actions.setTone({ v })}
          onResetKnobs={() => wb.actions.resetKnobs()}
          onClearLog={() => wb.actions.clearLog()}
          onCopyCode={(code) => wb.actions.copyCode({ code })}
          onOpenPalette={() => arch.actions.openPalette()}
          onCycleTheme={() => arch.actions.cycleTheme()}
        >
          {isStoryRoute ? (
            activeStory.id === "sink-showcase" ? (
              <SinkShowcase
                sink={sink.state}
                sinkActions={sink.actions}
                storyState={st.state}
                storyActions={st.actions}
              />
            ) : (
              <StoryCanvas
                storyId={activeStory.id}
                preset={wb.state.preset}
                disabled={wb.state.disabled}
                multi={wb.state.multi}
                orientation={orientation}
                tone={tone}
                s={st.state}
                a={st.actions}
                onLog={(event) => wb.actions.log({ event })}
              />
            )
          ) : (
            <Router />
          )}
        </StorybookShell>

        <CommandPalette
          id="global-cmdk"
          open={arch.state.paletteOpen}
          onDismiss={() => arch.actions.closePalette()}
          groups={[
            {
              heading: "Stories (50+ Primitives)",
              items: STORIES.map((stMeta) => ({
                id: stMeta.id,
                label: `${stMeta.layer} · ${stMeta.title}`,
                onSelect: () => goStory(stMeta.id),
              })),
            },
            {
              heading: "Appearance",
              items: [
                { id: "theme", label: "Cycle Theme (System / Light / Dark)", shortcut: "T", onSelect: () => arch.actions.cycleTheme() },
              ],
            },
          ]}
        />
      </>
    );
  },
});

export default app({
  title: "Doomed Storybook",
  features: [Workbench, StoryState, SinkState, SinkPlayer, SinkFlow, SinkCells, SinkPlay, SinkForms, Behaviors, Architecture, AuthPrompt, Router, Chrome],
  view: () => <Chrome />,
});
