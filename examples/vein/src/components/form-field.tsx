// Pure labeled form-field wrapper keeping form JSX clean and under Doomed's 300-line feature cap.
import { Stack, Text, type Node } from "doomed";

export function FormField({ label, children }: { label: string; children: Node }) {
  return (
    <Stack gap="xs">
      <Text size="xs" weight="bold" color="muted">{label}</Text>
      {children}
    </Stack>
  );
}
