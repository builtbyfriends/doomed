// Faithful Seven Years left desktop sidebar (`01-ProjectChat` Launch Pad screen).
import { Icon, Press, Stack, Surface, Text, type IconName, type Signal } from "doomed";

function CountDot({ count }: { count: number }) {
  return (
    <Surface color="contrast" border="none" padding="xs" radius="full">
      <Text size="xs">{String(count)}</Text>
    </Surface>
  );
}

function AvatarCircle({ initials, color, square = false }: { initials: string; color: Signal; square?: boolean }) {
  return (
    <Surface color={color} border="none" padding="xs" radius={square ? "sm" : "full"}>
      <Text size="xs" role="heading">
        {initials}
      </Text>
    </Surface>
  );
}

function SidebarRow({
  label,
  icon,
  iconColor,
  avatar,
  selected = false,
  selectedColor,
  bold = false,
  meta,
  metaColor,
  count,
  unreadDot = false,
  onPress,
}: {
  label: string;
  icon?: IconName;
  iconColor?: Signal | "muted" | "text";
  avatar?: { initials: string; color: Signal };
  selected?: boolean;
  selectedColor?: Signal;
  bold?: boolean;
  meta?: string;
  metaColor?: "muted" | Signal;
  count?: number;
  unreadDot?: boolean;
  onPress: () => void;
}) {
  return (
    <Press label={label} variant="ghost" compact selected={selected} color={selectedColor} onPress={onPress}>
      <Stack
        direction="row"
        align="center"
        start={
          <Stack direction="row" gap="sm" align="center">
            {icon && <Icon name={icon} size={16} color={selected && selectedColor ? selectedColor : iconColor ?? "muted"} />}
            {avatar && <AvatarCircle initials={avatar.initials} color={avatar.color} />}
            <Text size="sm" role={bold || selected ? "heading" : undefined}>
              {label}
            </Text>
          </Stack>
        }
        end={
          count !== undefined && count > 0 ? (
            <CountDot count={count} />
          ) : unreadDot ? (
            <Icon name="dot" size={12} color="text" />
          ) : meta ? (
            <Text size="xs" color={selected && selectedColor ? selectedColor : metaColor ?? "muted"}>
              {meta}
            </Text>
          ) : null
        }
      />
    </Press>
  );
}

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
                <AvatarCircle initials="Z" color="warning" />
                <Text size="sm" role="heading">
                  Zack
                </Text>
                <Icon name="dot" size={12} color="success" />
              </Stack>
            }
            end={
              <Press label="Theme" variant="ghost" compact onPress={() => onNavigate("theme")}>
                <Icon name="sun" size={16} color="muted" />
              </Press>
            }
          />
        }
      >
        <Stack
          direction="row"
          align="center"
          label="Workspace bar"
          start={<AvatarCircle initials="AS" color="accent" square />}
          end={
            <Stack direction="row" gap="xs" align="center">
              <Press label="Toggle sidebar" variant="ghost" compact onPress={() => onNavigate("launch-pad")}>
                <Icon name="sidebar" size={16} color="muted" />
              </Press>
              <Press label="Search workspace" variant="ghost" compact onPress={() => onNavigate("search")}>
                <Icon name="search" size={16} color="muted" />
              </Press>
              <Press label="Go back" variant="ghost" compact onPress={() => onNavigate("launch-pad")}>
                <Icon name="back" size={16} color="muted" />
              </Press>
            </Stack>
          }
        />

        <Stack gap="xs" label="Primary nav">
          <SidebarRow label="New chat" icon="pencil" meta="⌘N" selected={activePlace === "new-chat"} onPress={() => onNavigate("new-chat")} />
          <SidebarRow label="Inbox" icon="inbox" count={inboxCount} selected={activePlace === "inbox"} onPress={() => onNavigate("inbox")} />
          <SidebarRow label="Bots" icon="bot" selected={activePlace === "bots"} onPress={() => onNavigate("bots")} />
          <SidebarRow label="Schedules" icon="clock" selected={activePlace === "schedules"} onPress={() => onNavigate("schedules")} />
          <SidebarRow label="Changes" icon="pr" count={changesCount} selected={activePlace === "changes"} onPress={() => onNavigate("changes")} />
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
              <Press label="New project" variant="ghost" compact onPress={() => onNavigate("new-project")}>
                <Icon name="plus" size={12} color="muted" />
              </Press>
            }
          />
          <SidebarRow
            label="Launch Pad"
            icon="board"
            iconColor="info"
            selected={activePlace === "launch-pad"}
            selectedColor="info"
            meta="4m"
            onPress={() => onNavigate("launch-pad")}
          />
          <SidebarRow
            label="Habit tracker"
            icon="board"
            iconColor="success"
            selected={activePlace === "habit-tracker"}
            meta="1h"
            onPress={() => onNavigate("habit-tracker")}
          />
          <SidebarRow
            label="Site refresh"
            icon="board"
            iconColor="warning"
            selected={activePlace === "site-refresh"}
            meta="2d"
            onPress={() => onNavigate("site-refresh")}
          />
        </Stack>

        <Stack gap="xs" label="Channels">
          <Text size="xs" color="muted">
            Channels
          </Text>
          <SidebarRow
            label="general"
            icon="hash"
            iconColor="text"
            bold
            unreadDot
            selected={activePlace === "general"}
            onPress={() => onNavigate("general")}
          />
          <SidebarRow label="design" icon="hash" meta="1h" selected={activePlace === "design"} onPress={() => onNavigate("design")} />
          <SidebarRow
            label="Standup"
            icon="voice"
            meta="2 in call"
            metaColor="success"
            selected={activePlace === "standup"}
            onPress={() => onNavigate("standup")}
          />
        </Stack>

        <Stack gap="xs" label="Direct">
          <Text size="xs" color="muted">
            Direct
          </Text>
          <SidebarRow
            label="Maya"
            avatar={{ initials: "M", color: "danger" }}
            meta="3m"
            selected={activePlace === "maya"}
            onPress={() => onNavigate("maya")}
          />
          <SidebarRow
            label="Sam"
            avatar={{ initials: "S", color: "warning" }}
            meta="1d"
            selected={activePlace === "sam"}
            onPress={() => onNavigate("sam")}
          />
        </Stack>
      </Stack>
    </Surface>
  );
}
