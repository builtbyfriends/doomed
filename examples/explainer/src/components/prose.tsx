import { Divider, type Node, Stack, Text } from "doomed";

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

/** Paragraphs that belong together. Between them and a figure is more space. */
export const Prose = ({ children }: { children: string[] }) => (
  <Stack gap="md">
    {children.map((text) => (
      <Text key={text}>{parts(text)}</Text>
    ))}
  </Stack>
);

export const Section = ({ title, children }: { title: string; children?: Node }) => (
  <Stack gap="lg" label={title}>
    <Stack gap="sm">
      <Text role="heading" size="lg">
        {title}
      </Text>
      <Divider />
    </Stack>
    {children}
  </Stack>
);

/** A sentence that people should remember, with the text that leads to it or explains it. */
export const Rule = ({ title, children }: { title: string; children: string[] }) => (
  <Stack gap="sm">
    <Text role="heading" weight="bold">
      {title}
    </Text>
    <Prose>{children}</Prose>
  </Stack>
);

/** Where a number comes from. */
export const Source = ({ children }: { children: string }) => (
  <Text size="sm" color="muted">
    {parts(children)}
  </Text>
);
