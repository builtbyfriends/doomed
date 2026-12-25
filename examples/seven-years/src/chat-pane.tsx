// Faithful Seven Years center Project Chat pane (`01-ProjectChat` Launch Pad).
import { Icon, IconButton, Input, Menu, Press, Stack, Surface, Text } from "doomed";
import { EMPTY_STATE_OPTIONS } from "./project-data";

export interface ChatPaneProps {
  mergedLp14: boolean;
  showEmptyStates: boolean;
  pickedEmptyState: string;
  draft: string;
  sentMessages: readonly string[];
  onSeeEmptyStates: () => void;
  onPickEmptyState: (id: string) => void;
  onMergeLp14: () => void;
  onDraftChange: (value: string) => void;
  onSend: () => void;
  onNewTab: () => void;
  invited: boolean;
  showBoard: boolean;
  onInvite: () => void;
  onToggleBoard: () => void;
}

export function ChatPane({
  mergedLp14,
  showEmptyStates,
  pickedEmptyState,
  draft,
  sentMessages,
  onSeeEmptyStates,
  onPickEmptyState,
  onMergeLp14,
  onDraftChange,
  onSend,
  onNewTab,
  invited,
  showBoard,
  onInvite,
  onToggleBoard,
}: ChatPaneProps) {
  const canSend = draft.trim().length > 0;

  return (
    <Surface color="surface" width="fill" height="fill" padding="md" radius="none" border="none" label="Project chat">
      <Stack
        height="fill"
        gap="lg"
        end={
          <Surface color="surface" border="strong" radius="full" padding="xs" label="Composer">
            <Stack direction="row" gap="xs" align="center">
              <IconButton icon="plus" label="Add attachment" variant="outline" round onPress={onNewTab} ink="muted" />
              <Input
                variant="plain"
                width="fill"
                label="Ask Launch Pad or start a card"
                value={draft}
                onChange={onDraftChange}
                onSubmit={onSend}
              />
              <IconButton icon="up" label="Send message" variant="solid" round disabled={!canSend} onPress={onSend} />
            </Stack>
          </Surface>
        }
      >
        <Stack
          direction="row"
          align="center"
          label="Chat bar"
          start={
            <Stack direction="row" gap="xs" align="center">
              <Press label="Launch Pad tab" variant="ghost" compact selected onPress={() => {}}>
                <Stack direction="row" gap="xs" align="center">
                  <Icon name="board" size={16} color="info" />
                  <Text size="sm" role="heading">
                    Launch Pad
                  </Text>
                </Stack>
              </Press>
              <IconButton icon="plus" label="New chat tab" onPress={onNewTab} ink="muted" />
            </Stack>
          }
          end={
            <Stack direction="row" gap="xs" align="center">
              <Press label={invited ? "Invite link copied" : "Invite"} variant="ghost" compact onPress={onInvite}>
                <Text size="sm" role="heading">
                  {invited ? "Invite link copied" : "Invite"}
                </Text>
              </Press>
              <Menu
                id="chat-options"
                label="Chat options"
                triggerIcon="more"
                items={[{ id: "board", label: showBoard ? "Hide the board" : "Show the board", onSelect: onToggleBoard }]}
              />
            </Stack>
          }
        />

        <Stack gap="lg" label="Conversation">
          <Stack align="end" gap="xs">
            <Text size="xs" color="muted">
              You
            </Text>
            <Surface color="control" border="none" radius="lg" padding="sm">
              <Text size="sm">Where are we on streaks? I want it out this week.</Text>
            </Surface>
          </Stack>

          <Stack gap="sm" label="Launch Pad reply">
            <Stack direction="row" gap="sm" align="center">
              <Icon name="pixelBot" size={20} color="warning" />
              <Text size="sm" role="heading">
                Launch Pad
              </Text>
              <Surface color="control" border="none" radius="sm" padding="xs">
                <Text size="xs" color="muted">
                  BOT
                </Text>
              </Surface>
              <Text size="xs" color="muted">
                Worked 1m 57s
              </Text>
            </Stack>

            <Text size="md">
              Streaks are 8 of 13 cards in. Scout&apos;s deep link fix is ready to merge, and Pixel has three empty states for you to pick from. Both are at the top of Needs you.
            </Text>
            <Text size="md">
              Juno is on the 8 PM reminder now. If you pick an empty state by this afternoon, the rest can land Thursday.
            </Text>

            <Stack direction="row" gap="sm" align="center">
              <Press label="See the empty states" variant="outline" radius="full" onPress={onSeeEmptyStates}>
                <Text size="sm" role="heading">
                  See the empty states
                </Text>
              </Press>
              <Press
                label={mergedLp14 ? "Merged LP-14" : "Merge LP-14"}
                variant="solid"
                radius="full"
                disabled={mergedLp14}
                onPress={onMergeLp14}
              >
                <Text size="sm" role="heading">
                  {mergedLp14 ? "Merged LP-14" : "Merge LP-14"}
                </Text>
              </Press>
            </Stack>
          </Stack>

          {showEmptyStates && (
            <Surface key="empty-states" motion="spatial" color="surfaceHigh" border="none" radius="md" padding="sm" label="Empty state options">
              <Stack gap="xs">
                <Stack direction="row" gap="xs" align="center">
                  <Icon name="pixelBot" size={16} color="accent" />
                  <Text size="sm" role="heading">
                    Pixel · LP-9 Empty state options
                  </Text>
                </Stack>
                {EMPTY_STATE_OPTIONS.map((opt) => (
                  <Press
                    key={opt.id}
                    label={opt.title}
                    variant="ghost"
                    compact
                    selected={pickedEmptyState === opt.id}
                    color="accent"
                    onPress={() => onPickEmptyState(opt.id)}
                  >
                    <Stack gap="xs">
                      <Text size="sm" role="heading">
                        {opt.title}
                      </Text>
                      <Text size="xs" color="muted">
                        {opt.detail}
                      </Text>
                    </Stack>
                  </Press>
                ))}
              </Stack>
            </Surface>
          )}

          {mergedLp14 && (
            <Stack key="merged-lp14" motion="spatial" gap="xs">
              <Stack direction="row" gap="xs" align="center">
                <Icon name="statusDone" size={16} color="success" />
                <Text size="sm" role="heading">
                  Merged LP-14 into main
                </Text>
              </Stack>
              <Text size="xs" color="muted">
                PR #214 (+24 -5) landed cleanly and LP-14 moved to Done.
              </Text>
            </Stack>
          )}

          {sentMessages.map((msg, idx) => (
            <Stack key={`sent-${idx}`} motion="spatial" align="end" gap="xs">
              <Text size="xs" color="muted">
                You
              </Text>
              <Surface color="control" border="none" radius="lg" padding="sm">
                <Text size="sm">{msg}</Text>
              </Surface>
            </Stack>
          ))}
        </Stack>
      </Stack>
    </Surface>
  );
}
