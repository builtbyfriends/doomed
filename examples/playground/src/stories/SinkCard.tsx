// The frame that every Kitchen Sink card shares: the demo on top, then what to try and what it's made of.
import { Kbd, Stack, Surface, Text, type Node } from "doomed";

export function SinkCard({ label, title, hint, parts, children }: {
  key?: string;
  label: string;
  title: string;
  hint: string;
  parts: readonly string[];
  children?: Node;
}) {
  return (
    <Surface color="surface" radius="lg" padding="md" shadow="sm" label={label}>
      <Stack gap="md">
        {children}
        <Stack gap="xs">
          <Text size="sm" weight="bold">{title}</Text>
          <Text size="sm" color="muted">{hint}</Text>
          <Stack direction="row" gap="xs" align="center">
            {parts.map((part) => <Kbd key={part}>{part}</Kbd>)}
          </Stack>
        </Stack>
      </Stack>
    </Surface>
  );
}
