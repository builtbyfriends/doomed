import { Divider, type Node, Stack, Surface, Text } from "doomed";

/** Text with `code` between backticks. */
const parts = (text: string) =>
  text.split("`").map((part, index) =>
    index % 2 ? (
      <Text mono color="accent">
        {part}
      </Text>
    ) : (
      part
    ),
  );

export const P = ({ children }: { children: string }) => <Text>{parts(children)}</Text>;

export const Section = ({ title, children }: { title: string; children?: Node }) => (
  <Stack gap="md" label={title}>
    <Divider />
    <Text role="heading" size="lg">
      {title}
    </Text>
    {children}
  </Stack>
);

export const Note = ({ children }: { children: string }) => (
  <Surface color="surfaceLow" padding="md">
    <Text size="sm" color="muted">
      {parts(children)}
    </Text>
  </Surface>
);

export const Points = ({ items }: { items: [name: string, text: string][] }) => (
  <Stack gap="sm" divided>
    {items.map(([name, text]) => (
      <Stack key={name} gap="xs">
        <Text weight="bold">{name}</Text>
        <Text color="muted">{parts(text)}</Text>
      </Stack>
    ))}
  </Stack>
);
