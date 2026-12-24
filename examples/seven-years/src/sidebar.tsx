// Faithful Seven Years left desktop sidebar (`01-ProjectChat` Launch Pad screen).
import { Avatar, Icon, IconButton, ListRow, Stack, Surface, Text } from "doomed";

export function WorkspaceSidebar({
  activePlace,
  inboxCount,
  changesCount,
  onNavigate,
}: {
  activePlace: string;
  inboxCount: number;
  changesCount: number;
  onNavigate: (place: string) => void;
}) {
  return (
    <Surface color="surfaceLow" width="sidebar" height="fill" padding="sm" radius="none" border="none" label="Sidebar">
      <Stack
        height="fill"
        gap="md"
        end={
          <Stack
            direction="row"
            align="center"
            label="Account"
            start={
              <Stack direction="row" gap="sm" align="center">
                <Avatar name="Zack" size={22} color="warning" dot="success" />
                <Text size="sm" role="heading">
                  Zack
                </Text>
              </Stack>
            }
            end={
              <IconButton icon="sun" label="Theme" onPress={() => onNavigate("theme")} ink="muted" />
            }
          />
        }
      >
        <Stack
          direction="row"
          align="center"
          label="Workspace bar"
          start={<Avatar name="Acme Studio" size={24} />}
          end={
            <Stack direction="row" gap="xs" align="center">
              <IconButton icon="sidebar" label="Toggle sidebar" onPress={() => onNavigate("launch-pad")} ink="muted" />
              <IconButton icon="search" label="Search workspace" onPress={() => onNavigate("search")} ink="muted" />
              <IconButton icon="back" label="Go back" onPress={() => onNavigate("launch-pad")} ink="muted" />
            </Stack>
          }
        />

        <Stack gap="xs" label="Primary nav">
          <ListRow label="New chat" icon="pencil" end="⌘N" selected={activePlace === "new-chat"} onPress={() => onNavigate("new-chat")} />
          <ListRow label="Inbox" icon="inbox" count={inboxCount} selected={activePlace === "inbox"} onPress={() => onNavigate("inbox")} />
          <ListRow label="Bots" icon="bot" selected={activePlace === "bots"} onPress={() => onNavigate("bots")} />
          <ListRow label="Schedules" icon="clock" selected={activePlace === "schedules"} onPress={() => onNavigate("schedules")} />
          <ListRow label="Changes" icon="pr" count={changesCount} selected={activePlace === "changes"} onPress={() => onNavigate("changes")} />
        </Stack>

        <Stack gap="xs" label="Projects">
          <Stack
            direction="row"
            align="center"
            start={
              <Text size="xs" color="muted">
                Projects
              </Text>
            }
            end={
              <IconButton icon="plus" label="New project" onPress={() => onNavigate("new-project")} ink="muted" />
            }
          />
          <ListRow
            label="Launch Pad"
            icon="board"
            iconColor="info"
            selected={activePlace === "launch-pad"}
            color="info"
            end="4m"
            onPress={() => onNavigate("launch-pad")}
          />
          <ListRow
            label="Habit tracker"
            icon="board"
            iconColor="success"
            selected={activePlace === "habit-tracker"}
            end="1h"
            onPress={() => onNavigate("habit-tracker")}
          />
          <ListRow
            label="Site refresh"
            icon="board"
            iconColor="warning"
            selected={activePlace === "site-refresh"}
            end="2d"
            onPress={() => onNavigate("site-refresh")}
          />
        </Stack>

        <Stack gap="xs" label="Channels">
          <Text size="xs" color="muted">
            Channels
          </Text>
          <ListRow
            label="general"
            icon="hash"
            iconColor="text"
            bold
            end={<Icon name="dot" size={12} color="text" />}
            selected={activePlace === "general"}
            onPress={() => onNavigate("general")}
          />
          <ListRow label="design" icon="hash" end="1h" selected={activePlace === "design"} onPress={() => onNavigate("design")} />
          <ListRow
            label="Standup"
            icon="voice"
            end={<Text size="xs" color="success">2 in call</Text>}
            selected={activePlace === "standup"}
            onPress={() => onNavigate("standup")}
          />
        </Stack>

        <Stack gap="xs" label="Direct">
          <Text size="xs" color="muted">
            Direct
          </Text>
          <ListRow
            label="Maya"
            start={<Avatar name="Maya" size={20} color="danger" />}
            end="3m"
            selected={activePlace === "maya"}
            onPress={() => onNavigate("maya")}
          />
          <ListRow
            label="Sam"
            start={<Avatar name="Sam" size={20} color="warning" />}
            end="1d"
            selected={activePlace === "sam"}
            onPress={() => onNavigate("sam")}
          />
        </Stack>
      </Stack>
    </Surface>
  );
}
