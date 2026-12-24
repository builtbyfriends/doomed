// The first page: what needs someone, how each project is doing, and what the last checks found.
import { Banner, Button, DataTable, EmptyState, IconButton, Scroll, Stack, Surface, Text } from "doomed";
import { shortSha } from "./helpers";

export interface DomainItem {
  id: string;
  name: string;
  lkgrSha: string;
  pendingCount: number;
  quarantinedCount: number;
  fixForwardCount: number;
  needsHilCount: number;
}

export interface TickItem {
  id: string;
  seq: number;
  at: number;
  summary: string;
}

const TIME = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const orDash = (count: number) => (count === 0 ? "–" : String(count));

const PROJECT_COLUMNS = [
  { key: "name", label: "Project" },
  { key: "attention", label: "Attention", width: 72, format: orDash },
  { key: "waiting", label: "Waiting", width: 72, format: orDash },
  { key: "lastGood", label: "Last good", width: 88, align: "end" as const, format: shortSha },
];

export function Overview({
  domains,
  ticks,
  attention,
  onAttention,
  onProject,
  onCheck,
  onRefresh,
}: {
  domains: readonly DomainItem[];
  ticks: readonly TickItem[];
  attention: number;
  onAttention: () => void;
  onProject: (id: string) => void;
  onCheck: () => void;
  onRefresh: () => void;
}) {
  const waiting = domains.reduce((sum, d) => sum + d.pendingCount, 0);
  const checks = [...ticks].sort((a, b) => b.seq - a.seq).slice(0, 8);

  return (
    <Surface color="surface" border="none" radius="none" width="fill" height="fill" padding={{ x: "xl", y: "lg" }} label="Overview">
      <Scroll height="fill" gap="xl">
        <Stack
          direction="row"
          align="center"
          start={
            <Stack gap="none">
              <Text size="lg" role="heading">Overview</Text>
              <Text size="sm" color="muted">{waiting === 0 ? "Every change was checked" : `${waiting} ${waiting === 1 ? "change waits" : "changes wait"} for the next check`}</Text>
            </Stack>
          }
          end={
            <Stack direction="row" gap="sm" align="center">
              <IconButton icon="refresh" label="Refresh" ink="muted" onPress={onRefresh} />
              <Button label="Check now" color="accent" onPress={onCheck} />
            </Stack>
          }
        />
        {attention > 0 && (
          <Banner message={`${attention} ${attention === 1 ? "change needs" : "changes need"} attention`} color="warning" action={{ label: "Show them", onPress: onAttention }} />
        )}
        <Stack gap="sm" label="Projects">
          <Text weight="bold" role="heading">Projects</Text>
          <DataTable
            id="projects"
            label="Projects"
            columns={PROJECT_COLUMNS}
            rows={domains.map((d) => ({ id: d.id, name: d.name, attention: d.quarantinedCount + d.fixForwardCount + d.needsHilCount, waiting: d.pendingCount, lastGood: d.lkgrSha }))}
            onRowPress={onProject}
          />
        </Stack>
        <Stack gap="sm" label="Last checks">
          <Text weight="bold" role="heading">Last checks</Text>
          {checks.length === 0 ? (
            <EmptyState title="No checks yet" />
          ) : (
            <Stack divided gap="sm">
              {checks.map((check) => (
                <Stack key={check.id} direction="row" start={<Text>{check.summary}</Text>} end={<Text size="sm" color="muted">{TIME.format(check.at)}</Text>} />
              ))}
            </Stack>
          )}
        </Stack>
      </Scroll>
    </Surface>
  );
}
