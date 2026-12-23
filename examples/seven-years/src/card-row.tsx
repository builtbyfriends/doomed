// Compact pills, card rows, and collapsible status group headers for the Project Board pane.
import { Icon, Press, Stack, Surface, Text, type IconName, type Signal } from "doomed";
import type { BotRef, CardStatus, ProjectCard } from "./project-data";

export const STATUS_ICON: Record<CardStatus, { name: IconName; color: Signal | "muted" }> = {
  needs: { name: "statusNeeds", color: "warning" },
  working: { name: "statusWorking", color: "info" },
  queued: { name: "statusQueued", color: "muted" },
  done: { name: "statusDone", color: "success" },
};

export function MetaPill({ text }: { text: string }) {
  return (
    <Surface color="control" border="none" radius="full" padding="xs">
      <Text size="xs" color="muted">
        {text}
      </Text>
    </Surface>
  );
}

export function DiffPill({ added, removed }: { added: number; removed: number }) {
  return (
    <Surface color="control" border="none" radius="full" padding="xs">
      <Stack direction="row" gap="xs" align="center">
        <Text size="xs" color="success">
          +{added}
        </Text>
        <Text size="xs" color="danger">
          -{removed}
        </Text>
      </Stack>
    </Surface>
  );
}

export function BotPill({ bot }: { bot: BotRef }) {
  return (
    <Surface color="control" border="none" radius="full" padding="xs">
      <Stack direction="row" gap="xs" align="center">
        <Icon name="pixelBot" size={12} color={bot.color} />
        <Text size="xs" color="muted">
          {bot.name}
        </Text>
      </Stack>
    </Surface>
  );
}

export function CardRow({ card, selected, onSelect }: { card: ProjectCard; selected: boolean; onSelect: (id: string) => void }) {
  const icon = STATUS_ICON[card.status];
  return (
    <Press key={card.id} motion="spatial" label={`${card.id} ${card.title}`} variant="ghost" compact selected={selected} onPress={() => onSelect(card.id)}>
      <Stack
        direction="row"
        align="center"
        gap="sm"
        start={
          <Stack direction="row" gap="sm" align="center">
            <Icon name={icon.name} size={16} color={icon.color} />
            <Text size="xs" color="muted">
              {card.id}
            </Text>
            <Text size="sm">{card.title}</Text>
          </Stack>
        }
        end={
          <Stack direction="row" gap="xs" align="center">
            {card.diff && <DiffPill added={card.diff.added} removed={card.diff.removed} />}
            {card.meta?.map((m) => (
              <MetaPill key={m} text={m} />
            ))}
            {card.bot && <BotPill bot={card.bot} />}
          </Stack>
        }
      />
    </Press>
  );
}

export function GroupHeader({
  status,
  title,
  count,
  open,
  onToggle,
}: {
  status: CardStatus;
  title: string;
  count: number;
  open: boolean;
  onToggle: () => void;
}) {
  const icon = STATUS_ICON[status];
  return (
    <Surface color="surfaceHigh" border="none" radius="sm" padding="none">
      <Press label={`${title} (${count})`} variant="ghost" compact onPress={onToggle}>
        <Stack direction="row" gap="sm" align="center">
          <Icon name={open ? "chevronDown" : "chevronRight"} size={12} color="muted" />
          <Icon name={icon.name} size={16} color={icon.color} />
          <Text size="sm" role="heading">
            {title}
          </Text>
          <Text size="xs" color="muted">
            {String(count)}
          </Text>
        </Stack>
      </Press>
    </Surface>
  );
}
