import { highlighter } from "@doomed/code";
import tsx from "@shikijs/langs-precompiled/tsx";
import { Divider, Stack, Surface, Text } from "doomed";

const colors = highlighter([tsx]);

/** A file, or a part of one. `lit` are the lines, from 0, that a figure points at. */
export const Code = ({ file, code, lit = [] }: { file: string; code: string; lit?: readonly number[] }) => (
  <Surface label={file} color="surfaceLow" padding="none">
    <Surface color="surfaceLow" padding="sm" border="none">
      <Text mono size="xs" color="muted">
        {file}
      </Text>
    </Surface>
    <Divider />
    <Surface color="surfaceLow" padding="sm" border="none">
      <Stack gap="none">
        {colors.lines(file, code).map((runs, index) => (
          <Surface key={index} color={lit.includes(index) ? "accent" : "surfaceLow"} padding="none" radius="none" border="none">
            <Text mono size="sm">
              {runs.length ? runs.map((run) => <Text color={run.color}>{run.text}</Text>) : " "}
            </Text>
          </Surface>
        ))}
      </Stack>
    </Surface>
  </Surface>
);

/** What a terminal shows. Lines that start with `$` are commands. */
export const Terminal = ({ label, text }: { label: string; text: string }) => (
  <Surface label={label} color="surfaceLow" padding="md">
    <Stack gap="none">
      {text.split("\n").map((line, index) => (
        <Text key={index} mono size="sm" color={line.startsWith("$") ? "text" : "muted"}>
          {line || " "}
        </Text>
      ))}
    </Stack>
  </Surface>
);
