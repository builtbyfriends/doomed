// The task that is open, beside the list.
import { Button, FieldRow, IconButton, NumberInput, Stack, Surface, Text } from "doomed";
import { PROJECTS, shortDate } from "../projects";
import { PriorityPicker } from "./PriorityPicker";

export function TaskDetails({
  task,
  onPriority,
  onPoints,
  onDone,
  onClose,
}: {
  task: { id: string; title: string; project: string; priority: string; points: number; dueDate: string; done: boolean };
  onPriority: (priority: string) => void;
  onPoints: (points: number) => void;
  onDone: () => void;
  onClose: () => void;
}) {
  return (
    <Surface color="surface" border="none" radius="none" width="fill" maxWidth={300} height="fill" padding="lg" label="Open task">
      <Stack gap="lg">
        <Stack direction="row" gap="sm">
          <Stack width="fill">
            <Text weight="medium" role="heading">{task.title}</Text>
          </Stack>
          <IconButton icon="close" label="Close" ink="muted" onPress={onClose} />
        </Stack>
        <Stack gap="sm">
          <FieldRow label="Project" value={PROJECTS.find((p) => p.id === task.project)?.name ?? ""} />
          <FieldRow label="Due" value={shortDate(task.dueDate)} />
          <FieldRow label="Priority" value={<PriorityPicker id="priority" label="Priority" value={task.priority} onChange={onPriority} />} />
          <FieldRow label="Points" value={<NumberInput id="points" label="Points" value={task.points} min={1} max={13} onChange={onPoints} />} />
        </Stack>
        <Button label={task.done ? "Reopen" : "Mark as done"} icon={task.done ? "refresh" : "check"} variant="outline" width="fill" onPress={onDone} />
      </Stack>
    </Surface>
  );
}
