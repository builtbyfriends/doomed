// The frame that every card has: the demo, its title, and the tags that filter the page.
import { Press, Scroll, Stack, Surface, Text, type Drawing } from "doomed";
import type { Tile, Tone } from "../types";

/** A closed line just inside a box with round corners. */
function outline(width: number, height: number, radius: number): number[] {
  const line: number[] = [];
  const r = radius - 0.5;
  const corners = [[width - radius, radius, -90], [width - radius, height - radius, 0], [radius, height - radius, 90], [radius, radius, 180]] as const;
  for (const [x, y, from] of corners) {
    for (let step = 0; step <= 8; step++) {
      const angle = ((from + (step * 90) / 8) * Math.PI) / 180;
      line.push(x + r * Math.cos(angle), y + r * Math.sin(angle));
    }
  }
  return [...line, line[0]!, line[1]!];
}

/** A thin line inside the edge, and on a blueprint the grid of the paper. */
const frame = (tone: Tone) => ({ width, height }: { width: number; height: number }): Drawing[] => {
  const grid: Drawing[] = [];
  if (tone === "blueprint") {
    for (let x = 24; x < width; x += 24) grid.push({ box: true, x, y: 0, width: 1, height, color: 0xffffff, alpha: 0.05 });
    for (let y = 24; y < height; y += 24) grid.push({ box: true, x: 0, y, width, height: 1, color: 0xffffff, alpha: 0.05 });
  }
  return [...grid, { points: outline(width, height, 22), stroke: 1, color: "text", alpha: 0.08 }];
};

export function Card({ tile, tags, picked, onPick }: { key?: string; tile: Tile; tags: readonly string[]; picked: readonly string[]; onPick: (tag: string) => void }) {
  const { id, title, blurb, size = "small", tone = "white", Demo } = tile;
  return (
    <Surface id={id} label={title} tile={size} palette={tone} color="surfaceLow" border="none" radius="lg" padding="lg" backdrop={frame(tone)}>
      <Stack height="fill" gap="md">
        <Stack height="fill" justify="center" gap="sm">
          <Demo />
        </Stack>
        <Stack gap="sm">
          <Text size="md" color="muted" lineHeight={20}>
            <Text weight="bold" color="text">{title}</Text>
            {` ${blurb}`}
          </Text>
          <Scroll label={`Made with, ${title}`} direction="row" gap="xs" roving="horizontal">
            {tags.map((tag) => (
              <Press key={tag} label={tag} compact radius="none" variant="line" selected={picked.includes(tag)} onPress={() => onPick(tag)}>
                <Text size="xs" mono lineHeight={13} color={picked.includes(tag) ? undefined : "muted"}>{tag}</Text>
              </Press>
            ))}
          </Scroll>
        </Stack>
      </Stack>
    </Surface>
  );
}
