// Crisp vector DOM/CoreText topology view of the Vein Two-Tier Optimistic Trunk Pipeline (no rasterized canvas text).
import { Badge, Grid, Stack, Surface, Text } from "doomed";

export interface PipelineCounts {
  admitted: number;
  verified: number;
  quarantined: number;
  fixForward: number;
  needsHil: number;
  receipts: number;
}

export function PipelineCanvas({ counts }: { counts: PipelineCounts }) {
  const attention = counts.quarantined + counts.needsHil + counts.fixForward;

  return (
    <Stack gap="sm" label="Vein Two-Tier Pipeline Topology">
      <Grid columns={4} gap="sm" label="Pipeline Stages">
        <Surface color="surfaceLow" padding="sm" radius="none" label="Stage 1 Edge">
          <Stack gap="xs">
            <Stack
              direction="row"
              align="center"
              start={<Text size="xs" weight="bold" color="muted">STAGE 1</Text>}
              end={<Badge label={`${counts.receipts} receipts`} color="info" />}
            />
            <Text size="sm" weight="bold">Tier-1 Edge</Text>
            <Text size="xs" color="muted">Signed local checks &amp; Ed25519 verdicts</Text>
          </Stack>
        </Surface>

        <Surface color="surfaceLow" padding="sm" radius="none" label="Stage 2 Admission">
          <Stack gap="xs">
            <Stack
              direction="row"
              align="center"
              start={<Text size="xs" weight="bold" color="muted">STAGE 2</Text>}
              end={<Badge label={`${counts.admitted} queued`} color="info" />}
            />
            <Text size="sm" weight="bold">Trunk Admission</Text>
            <Text size="xs" color="muted">Immediate branchless optimistic landing</Text>
          </Stack>
        </Surface>

        <Surface color="surfaceLow" padding="sm" radius="none" label="Stage 3 Central">
          <Stack gap="xs">
            <Stack
              direction="row"
              align="center"
              start={<Text size="xs" weight="bold" color="muted">STAGE 3</Text>}
              end={<Badge label="k2 + strict" color="warning" />}
            />
            <Text size="sm" weight="bold">Central Tier-2</Text>
            <Text size="xs" color="muted">Deterministic verification &amp; bisection</Text>
          </Stack>
        </Surface>

        <Surface color="surfaceLow" padding="sm" radius="none" label="Stage 4 LKGR">
          <Stack gap="xs">
            <Stack
              direction="row"
              align="center"
              start={<Text size="xs" weight="bold" color="muted">STAGE 4</Text>}
              end={<Badge label={`${counts.verified} verified`} color="success" />}
            />
            <Text size="sm" weight="bold">Verified LKGR</Text>
            <Text size="xs" color="muted">Advances refs/lkgr/* · canary → lkgr</Text>
          </Stack>
        </Surface>
      </Grid>

      <Surface color={attention > 0 ? "danger" : "surfaceLow"} padding="sm" radius="none" label="Quarantine Return Lane">
        <Stack
          direction="row"
          align="center"
          start={
            <Stack gap="xs">
              <Text size="sm" weight="bold">Quarantine / Fix-Forward / HIL Return Loop</Text>
              <Text size="xs" color="muted">
                {`${counts.quarantined} quarantined · ${counts.fixForward} fix-forward · ${counts.needsHil} waiting on human review — re-queues to Stage 2 on fix`}
              </Text>
            </Stack>
          }
          end={<Badge label={attention > 0 ? `${attention} active` : "Queue clear"} color={attention > 0 ? "danger" : "success"} />}
        />
      </Surface>
    </Stack>
  );
}
