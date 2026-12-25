// Faithful Seven Years right Project Cards / Pull Requests / Library pane (`01-ProjectChat` Launch Pad).
import { Icon, IconButton, Input, Press, Stack, Surface, Text } from "doomed";
import { BotPill, CardRow, DiffPill, GroupHeader, MetaPill } from "./card-row";
import { DONE_CARDS, INITIAL_CARDS, LIBRARY_DOCS, PULL_REQUESTS, type CardStatus, type ProjectCard } from "./project-data";

export interface CardsPaneProps {
  rightTab: "cards" | "prs" | "library";
  viewMode: "list" | "columns";
  mergedLp14: boolean;
  selectedCard: string;
  showNeeds: boolean;
  showWorking: boolean;
  showQueued: boolean;
  showDone: boolean;
  searching: boolean;
  query: string;
  onlyBots: boolean;
  onToggleSearch: () => void;
  onSearch: (value: string) => void;
  onToggleOnlyBots: () => void;
  onSelectTab: (tab: "cards" | "prs" | "library") => void;
  onSetViewMode: (mode: "list" | "columns") => void;
  onSelectCard: (id: string) => void;
  onToggleGroup: (group: CardStatus) => void;
  onTogglePane: () => void;
}

export function CardsPane({
  rightTab,
  viewMode,
  mergedLp14,
  selectedCard,
  showNeeds,
  showWorking,
  showQueued,
  showDone,
  searching,
  query,
  onlyBots,
  onToggleSearch,
  onSearch,
  onToggleOnlyBots,
  onSelectTab,
  onSetViewMode,
  onSelectCard,
  onToggleGroup,
  onTogglePane,
}: CardsPaneProps) {
  const wanted = query.trim().toLowerCase();
  const matches = (card: ProjectCard): boolean =>
    ((!onlyBots || card.bot !== undefined) && `${card.id} ${card.title}`.toLowerCase().includes(wanted)) || (card.children ?? []).some(matches);
  const needs = INITIAL_CARDS.filter((c) => c.status === "needs" && !(mergedLp14 && c.id === "LP-14")).filter(matches);
  const working = INITIAL_CARDS.filter((c) => c.status === "working").filter(matches);
  const queued = INITIAL_CARDS.filter((c) => c.status === "queued").filter(matches);
  const done = (mergedLp14 ? [{ ...INITIAL_CARDS[0]!, status: "done" as const }, ...DONE_CARDS] : DONE_CARDS).filter(matches);
  const openPrCount = mergedLp14 ? 1 : 2;

  return (
    <Surface color="surface" width="fill" height="fill" padding="md" radius="none" border="none" label="Project board">
      <Stack gap="md">
        <Stack
          direction="row"
          align="center"
          label="Board tabs"
          start={
            <Stack direction="row" gap="xs" align="center">
              <Press label="Cards" variant="ghost" compact selected={rightTab === "cards"} onPress={() => onSelectTab("cards")}>
                <Stack direction="row" gap="xs" align="center">
                  <Icon name="check" size={12} color={rightTab === "cards" ? "text" : "muted"} />
                  <Text size="sm" role={rightTab === "cards" ? "heading" : undefined}>
                    Cards
                  </Text>
                </Stack>
              </Press>
              <Press label="Pull requests" variant="ghost" compact selected={rightTab === "prs"} onPress={() => onSelectTab("prs")}>
                <Stack direction="row" gap="xs" align="center">
                  <Icon name="pr" size={12} color={rightTab === "prs" ? "text" : "muted"} />
                  <Text size="sm" role={rightTab === "prs" ? "heading" : undefined} color={rightTab === "prs" ? "text" : "muted"}>
                    Pull requests
                  </Text>
                  <Text size="xs" color="muted">
                    {String(openPrCount)}
                  </Text>
                </Stack>
              </Press>
              <Press label="Library" variant="ghost" compact selected={rightTab === "library"} onPress={() => onSelectTab("library")}>
                <Stack direction="row" gap="xs" align="center">
                  <Icon name="file" size={12} color={rightTab === "library" ? "text" : "muted"} />
                  <Text size="sm" role={rightTab === "library" ? "heading" : undefined} color={rightTab === "library" ? "text" : "muted"}>
                    Library
                  </Text>
                </Stack>
              </Press>
              <IconButton icon="plus" label="Add view" onPress={() => onSelectTab("cards")} ink="muted" />
            </Stack>
          }
          end={
            <IconButton icon="sidebar" label="Toggle board pane" onPress={onTogglePane} ink="muted" />
          }
        />

        <Stack
          direction="row"
          align="center"
          label="Board header"
          start={
            <Stack direction="row" gap="sm" align="center">
              <Icon name="board" size={16} color="info" />
              <Text size="lg" role="heading">
                Launch Pad
              </Text>
            </Stack>
          }
          end={
            <Stack direction="row" gap="xs" align="center">
              <IconButton icon="search" label="Search cards" selected={searching} onPress={onToggleSearch} ink="muted" />
              <IconButton icon="filter" label="Only cards with a bot" selected={onlyBots} onPress={onToggleOnlyBots} ink="muted" />
              <Surface color="control" border="none" radius="sm" padding="none">
                <Stack direction="row" gap="none" align="center">
                  <Press
                    label="List view"
                    variant={viewMode === "list" ? "outline" : "ghost"}
                    compact
                    onPress={() => onSetViewMode("list")}
                  >
                    <Icon name="list" size={16} color={viewMode === "list" ? "text" : "muted"} />
                  </Press>
                  <Press
                    label="Columns view"
                    variant={viewMode === "columns" ? "outline" : "ghost"}
                    compact
                    onPress={() => onSetViewMode("columns")}
                  >
                    <Icon name="columns" size={16} color={viewMode === "columns" ? "text" : "muted"} />
                  </Press>
                </Stack>
              </Surface>
            </Stack>
          }
        />

        {rightTab === "cards" && searching && <Input width="fill" label="Find a card" value={query} onChange={onSearch} />}

        {rightTab === "cards" && (
          <Stack key="tab-cards" motion="effects" gap="sm" label="Card groups">
            <Stack key="group-needs" motion="spatial" gap="xs" label="Needs you">
              <GroupHeader status="needs" title="Needs you" count={needs.length} open={showNeeds} onToggle={() => onToggleGroup("needs")} />
              {showNeeds && needs.map((card) => <CardRow key={card.id} card={card} selected={selectedCard === card.id} onSelect={onSelectCard} />)}
            </Stack>

            <Stack key="group-working" motion="spatial" gap="xs" label="Working">
              <GroupHeader status="working" title="Working" count={working.flatMap((c) => [c, ...(c.children ?? [])]).filter((c) => c.status === "working" && matches(c)).length} open={showWorking} onToggle={() => onToggleGroup("working")} />
              {showWorking &&
                working.map((card) => (
                  <Stack key={card.id} gap="xs">
                    <CardRow card={card} selected={selectedCard === card.id} onSelect={onSelectCard} />
                    {card.children && (
                      <Stack indent="md" guide gap="xs">
                        {card.children.filter(matches).map((child) => (
                          <CardRow key={child.id} card={child} selected={selectedCard === child.id} onSelect={onSelectCard} />
                        ))}
                      </Stack>
                    )}
                  </Stack>
                ))}
            </Stack>

            <Stack key="group-queued" motion="spatial" gap="xs" label="Queued">
              <GroupHeader status="queued" title="Queued" count={queued.length} open={showQueued} onToggle={() => onToggleGroup("queued")} />
              {showQueued && queued.map((card) => <CardRow key={card.id} card={card} selected={selectedCard === card.id} onSelect={onSelectCard} />)}
            </Stack>

            <Stack key="group-done" motion="spatial" gap="xs" label="Done">
              <GroupHeader status="done" title="Done" count={done.length} open={showDone} onToggle={() => onToggleGroup("done")} />
              {showDone && done.map((card) => <CardRow key={card.id} card={card} selected={selectedCard === card.id} onSelect={onSelectCard} />)}
            </Stack>
          </Stack>
        )}

        {rightTab === "prs" && (
          <Stack key="tab-prs" motion="effects" gap="xs" label="Pull requests list">
            {PULL_REQUESTS.map((pr) => {
              const isMerged = mergedLp14 && pr.cardId === "LP-14";
              return (
                <Surface key={pr.id} color="surfaceHigh" border="none" radius="sm" padding="sm">
                  <Stack
                    direction="row"
                    align="center"
                    start={
                      <Stack direction="row" gap="sm" align="center">
                        <Icon name={isMerged ? "statusDone" : "pr"} size={16} color={isMerged ? "success" : "info"} />
                        <Text size="xs" color="muted">
                          #{pr.number}
                        </Text>
                        <Text size="sm" role="heading">
                          {pr.title}
                        </Text>
                      </Stack>
                    }
                    end={
                      <Stack direction="row" gap="xs" align="center">
                        <DiffPill added={pr.added} removed={pr.removed} />
                        <MetaPill text={isMerged ? "Merged" : pr.state} />
                        <BotPill bot={pr.bot} />
                      </Stack>
                    }
                  />
                </Surface>
              );
            })}
          </Stack>
        )}

        {rightTab === "library" && (
          <Stack key="tab-library" motion="effects" gap="xs" label="Library docs">
            {LIBRARY_DOCS.map((doc) => (
              <Surface key={doc.id} color="surfaceHigh" border="none" radius="sm" padding="sm">
                <Stack gap="xs">
                  <Stack
                    direction="row"
                    align="center"
                    start={
                      <Stack direction="row" gap="sm" align="center">
                        <Icon name="file" size={16} color="muted" />
                        <Text size="sm" role="heading">
                          {doc.title}
                        </Text>
                      </Stack>
                    }
                    end={<MetaPill text={doc.tag} />}
                  />
                  <Text size="xs" color="muted">
                    {doc.summary}
                  </Text>
                </Stack>
              </Surface>
            ))}
          </Stack>
        )}
      </Stack>
    </Surface>
  );
}
