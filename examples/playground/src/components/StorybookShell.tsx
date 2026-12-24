// Full-bleed Storybook workbench shell: edge-to-edge searchable sidebar + full-height stage + bottom-docked addons.
import { Badge, Divider, Icon, Input, Kbd, Press, Scroll, Stack, Surface, Text, type Node } from "doomed";
import { STORIES, type StoryCategory, type StoryMeta } from "../stories/catalog";
import { StorybookAddons } from "./StorybookAddons";

const CATEGORIES: readonly StoryCategory[] = [
  "Showcase",
  "Foundations",
  "Behaviors",
  "Forms & Inputs",
  "Overlays & Nav",
  "Data & Display",
  "Architecture",
];

export interface StorybookShellProps {
  activeStory: StoryMeta;
  search: string;
  layerFilter: string;
  preset: string;
  disabled: boolean;
  multi: boolean;
  orientation: string;
  tone: string;
  actionLog: readonly string[];
  copiedNotice: string;
  themeLabel: string;
  onSearch: (v: string) => void;
  onLayerFilter: (v: string) => void;
  onSelectStory: (storyId: string) => void;
  onSelectPreset: (preset: string) => void;
  onSetDisabled: (v: boolean) => void;
  onSetMulti: (v: boolean) => void;
  onSetOrientation: (v: string) => void;
  onSetTone: (v: string) => void;
  onResetKnobs: () => void;
  onClearLog: () => void;
  onCopyCode: (code: string) => void;
  onOpenPalette: () => void;
  onCycleTheme: () => void;
  children: Node;
}

export function StorybookShell(p: StorybookShellProps) {
  const q = p.search.trim().toLowerCase();
  const visibleStories = STORIES.filter((st) => {
    if (p.layerFilter !== "All" && st.layer !== p.layerFilter) return false;
    if (!q) return true;
    return (
      st.title.toLowerCase().includes(q) ||
      st.id.toLowerCase().includes(q) ||
      st.category.toLowerCase().includes(q) ||
      st.summary.toLowerCase().includes(q)
    );
  });

  const curIdx = STORIES.findIndex((s) => s.id === p.activeStory.id);
  const prevStory = curIdx > 0 ? STORIES[curIdx - 1] : undefined;
  const nextStory = curIdx >= 0 && curIdx < STORIES.length - 1 ? STORIES[curIdx + 1] : undefined;

  const isSink = p.activeStory.id === "sink-showcase";

  return (
    <Stack direction="row" label="Doomed Storybook">
      {/* Sidebar automatically gets edge-to-edge full height, surfaceLow, no radius/border, and auto-fill Scroll */}
      <Surface width="sidebar" padding="sm" label="Storybook Sidebar">
        <Stack
          gap="sm"
          end={
            <Stack gap="xs">
              <Divider />
              <Press id="sb-cmdk" label="Jump to Story (⌘K)" variant="outline" compact width="fill" onPress={p.onOpenPalette}>
                <Stack
                  direction="row"
                  align="center"
                  start={<Text size="xs" color="muted">Jump to story...</Text>}
                  end={<Kbd>⌘K</Kbd>}
                />
              </Press>
              <Press id="sb-theme" label={`Theme: ${p.themeLabel}`} variant="ghost" compact onPress={p.onCycleTheme}>
                <Stack direction="row" gap="xs" align="center">
                  <Icon name="sun" size={16} color="muted" />
                  <Text size="xs">{`Theme: ${p.themeLabel}`}</Text>
                </Stack>
              </Press>
            </Stack>
          }
        >
          <Stack
            direction="row"
            gap="xs"
            align="center"
            start={
              <Stack direction="row" gap="xs" align="center">
                <Icon name="board" size={16} color="accent" />
                <Text size="md" serif weight="bold">Doomed Storybook</Text>
              </Stack>
            }
            end={<Badge label={`${STORIES.length}`} color="accent" />}
          />

          <Input
            id="sb-search"
            label="Filter stories"
            placeholder="Search 50+ components..."
            value={p.search}
            onChange={p.onSearch}
          />

          <Stack direction="row" gap="xs" align="center">
            {(["All", "L1", "L2", "L3", "L5"] as const).map((layer) => (
              <Press
                key={layer}
                id={`sb-layer-${layer.toLowerCase()}`}
                label={`Filter ${layer}`}
                compact
                variant={p.layerFilter === layer ? "outline" : "ghost"}
                shadow={p.layerFilter === layer ? "sm" : undefined}
                selected={p.layerFilter === layer}
                onPress={() => p.onLayerFilter(layer)}
              >
                <Text size="xs" mono>{layer}</Text>
              </Press>
            ))}
          </Stack>

          <Divider />

          <Scroll id="sb-story-list" label="Story Tree" gap="xs">
            {visibleStories.length === 0 ? (
              <Text size="xs" color="muted">{`No stories match "${p.search}"`}</Text>
            ) : (
              CATEGORIES.map((cat) => {
                const items = visibleStories.filter((st) => st.category === cat);
                if (items.length === 0) return null;
                return (
                  <Stack key={cat} gap="xs">
                    <Text size="xs" weight="bold" color="muted">{cat.toUpperCase()}</Text>
                    {items.map((st) => {
                      const active = st.id === p.activeStory.id;
                      return (
                        <Press
                          key={st.id}
                          id={`sb-nav-${st.id}`}
                          label={st.title}
                          compact
                          width="fill"
                          variant={active ? "outline" : "ghost"}
                          shadow={active ? "sm" : undefined}
                          selected={active}
                          onPress={() => p.onSelectStory(st.id)}
                        >
                          <Stack direction="row" gap="xs" align="center">
                            <Text size="xs" mono color={active ? "accent" : "muted"}>{st.layer}</Text>
                            <Text size="xs" weight={active ? "medium" : "regular"} truncate>{st.title}</Text>
                          </Stack>
                        </Press>
                      );
                    })}
                  </Stack>
                );
              })
            )}
          </Scroll>
        </Stack>
      </Surface>

      {/* Main workbench pane: warm stone canvas for Sink Bento cards, or focused Story Stage + Addons */}
      <Surface width="fill" color={isSink ? "surfaceLow" : "surface"} padding="md" label="Storybook Workbench">
        {isSink ? (
          <Scroll id="sb-sink-scroll" label="Kitchen Sink Showcase" gap="md">
            {p.children}
          </Scroll>
        ) : (
          <Stack
            gap="sm"
            end={
              <StorybookAddons
                activeStory={p.activeStory}
                disabled={p.disabled}
                multi={p.multi}
                orientation={p.orientation}
                tone={p.tone}
                actionLog={p.actionLog}
                copiedNotice={p.copiedNotice}
                onSetDisabled={p.onSetDisabled}
                onSetMulti={p.onSetMulti}
                onSetOrientation={p.onSetOrientation}
                onSetTone={p.onSetTone}
                onResetKnobs={p.onResetKnobs}
                onClearLog={p.onClearLog}
                onCopyCode={p.onCopyCode}
              />
            }
          >
            <Stack
              direction="row"
              gap="sm"
              align="center"
              start={
                <Stack gap="xs">
                  <Stack direction="row" gap="xs" align="center">
                    <Badge label={p.activeStory.layer} color="accent" />
                    <Badge label={p.activeStory.category} color="info" />
                    {p.activeStory.pattern ? <Badge label={`ARIA: ${p.activeStory.pattern}`} color="success" /> : null}
                  </Stack>
                  <Text size="xl" serif role="heading">{p.activeStory.title}</Text>
                </Stack>
              }
              end={
                <Stack direction="row" gap="xs" align="center">
                  <Press
                    id="sb-prev-story"
                    label="Previous Story"
                    compact
                    variant="outline"
                    disabled={!prevStory}
                    onPress={() => prevStory && p.onSelectStory(prevStory.id)}
                  >
                    <Text size="xs">‹ Prev</Text>
                  </Press>
                  <Press
                    id="sb-next-story"
                    label="Next Story"
                    compact
                    variant="outline"
                    disabled={!nextStory}
                    onPress={() => nextStory && p.onSelectStory(nextStory.id)}
                  >
                    <Text size="xs">Next ›</Text>
                  </Press>
                </Stack>
              }
            />

            <Text size="sm" color="muted">{p.activeStory.summary}</Text>

            {p.activeStory.presets.length > 1 ? (
              <Stack direction="row" gap="xs" align="center">
                <Text size="xs" color="muted" weight="medium">Presets:</Text>
                {p.activeStory.presets.map((presetName) => {
                  const active = p.preset === presetName || (p.preset === "Default" && presetName === p.activeStory.presets[0]);
                  return (
                    <Press
                      key={presetName}
                      id={`sb-preset-${presetName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                      label={`Preset: ${presetName}`}
                      compact
                      variant={active ? "solid" : "outline"}
                      color={active ? "accent" : undefined}
                      onPress={() => p.onSelectPreset(presetName)}
                    >
                      <Text size="xs">{presetName}</Text>
                    </Press>
                  );
                })}
              </Stack>
            ) : null}

            <Surface color="surfaceLow" radius="lg" padding="md" height="fill" label="Story Canvas">
              <Scroll id="sb-canvas-scroll" label="Canvas Stage" gap="sm">
                {p.children}
              </Scroll>
            </Surface>
          </Stack>
        )}
      </Surface>
    </Stack>
  );
}
