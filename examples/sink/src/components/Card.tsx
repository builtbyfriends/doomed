// The frame that every card has: the demo, its title, and the tags that filter the page.
import { Press, Stack, Surface, Text } from "doomed";
import type { Tile } from "../types";

export function Card({ tile, tags, picked, onPick }: { key?: string; tile: Tile; tags: readonly string[]; picked: readonly string[]; onPick: (tag: string) => void }) {
  const { id, title, blurb, size = "small", tone = "white", Demo } = tile;
  return (
    <Surface id={id} label={title} tile={size} palette={tone} color="surfaceLow" radius="lg">
      <Stack height="fill" gap="sm">
        <Stack height="fill" justify="center" gap="sm">
          <Demo />
        </Stack>
        <Stack gap="xs">
          <Text size="md" weight="bold">{title}</Text>
          <Text size="sm" color="muted">{blurb}</Text>
        </Stack>
        <Stack direction="row" gap="xs" roving="horizontal" label={`Made with, ${title}`}>
          {tags.map((tag) => (
            <Press key={tag} label={tag} compact radius="sm" variant="outline" selected={picked.includes(tag)} onPress={() => onPick(tag)}>
              <Text size="xs" mono color={picked.includes(tag) ? "accent" : "muted"}>{tag}</Text>
            </Press>
          ))}
        </Stack>
      </Stack>
    </Surface>
  );
}
