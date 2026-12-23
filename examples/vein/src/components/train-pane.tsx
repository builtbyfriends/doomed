// Pure Train Overview screen: KPI grid, Pipeline Canvas, Domain LKGR cards, and Tick History.
import { Badge, Card, EmptyState, FieldRow, Grid, Press, Progress, Scroll, Section, Stack, Surface, Text } from "doomed";
import { PipelineCanvas } from "./pipeline-canvas";
import { shortSha } from "./helpers";

export interface DomainItem {
  id: string;
  name: string;
  repo: string;
  trunk: string;
  lkgrSha: string;
  pendingCount: number;
  quarantinedCount: number;
  fixForwardCount: number;
  needsHilCount: number;
  lastTickAction: string;
  lastTickPassed: boolean;
  lastTickTier2Runs: number;
  doomedPromoted: boolean;
  incidentsSynced: number;
}

export interface TickItem {
  id: string;
  seq: number;
  at: number;
  summary: string;
  action: string;
  domainsPassed: number;
  domainsFailed: number;
  incidentsSynced: number;
  doomedPromoted: boolean;
  serverUrl: string;
}

export function TrainPane({
  domains,
  ticks,
  counts,
  onSelectDomain,
  onRunTick,
}: {
  domains: readonly DomainItem[];
  ticks: readonly TickItem[];
  counts: {
    totalBundles: number;
    admitted: number;
    verified: number;
    quarantined: number;
    fixForward: number;
    needsHil: number;
    receipts: number;
  };
  onSelectDomain: (domainId: string) => void;
  onRunTick: () => void;
}) {
  const attentionTotal = counts.quarantined + counts.fixForward + counts.needsHil;
  const healthyPct = counts.totalBundles > 0 ? Math.round((counts.verified / counts.totalBundles) * 100) : 100;

  return (
    <Scroll label="Train Overview Scroll" height="fill">
      <Surface color="surfaceLow" border="none" radius="none" padding="md">
        <Stack gap="lg">
        <Grid columns={4} gap="md" label="Train Metrics">
          <Card title={String(counts.totalBundles)} subtitle="Total Bundles" label="Metric Bundles">
            <Badge label={`${counts.admitted} queued`} color="info" />
          </Card>
          <Card title={String(counts.receipts)} subtitle="Signed Receipts" label="Metric Receipts">
            <Badge label="Ed25519 + k2" color="info" />
          </Card>
          <Card title={String(attentionTotal)} subtitle="Needs Attention" label="Metric Attention">
            <Badge
              label={attentionTotal > 0 ? `${counts.quarantined}Q · ${counts.fixForward}FF · ${counts.needsHil}HIL` : "All clear"}
              color={attentionTotal > 0 ? "danger" : "success"}
            />
          </Card>
          <Card title={`${healthyPct}%`} subtitle="Verified LKGR Share" label="Metric LKGR">
            <Progress label="Verified bundle ratio" value={healthyPct} max={100} width={140} color="success" />
          </Card>
        </Grid>

        <Card
          title="Optimistic Branchless Trunk Pipeline"
          subtitle="Edge Tier-1 receipts admit immediately; Central Tier-2 verifies and promotes LKGR or auto-reverts to Quarantine"
          label="Pipeline Topology"
          action={<Press label="Run Tier-2 Tick" color="accent" onPress={onRunTick} />}
        >
          <PipelineCanvas counts={counts} />
        </Card>

        <Section title="Domain LKGR Status" subtitle="Per-domain refs/lkgr/* advancement, pending batches, and quarantine load" label="Domains Section">
          {domains.length === 0 ? (
            <EmptyState title="No domains synced" detail="Connect to a live Vein server in Bridge & Incidents." />
          ) : (
            <Grid columns={domains.length === 1 ? 1 : domains.length === 2 ? 2 : 3} gap="md" label="Domain Cards">
              {domains.map((dom) => {
                const domAttention = dom.quarantinedCount + dom.fixForwardCount + dom.needsHilCount;
                const badgeColor = domAttention > 0 ? "danger" : dom.pendingCount > 0 ? "info" : "success";
                const badgeText = domAttention > 0 ? `${domAttention} attention` : dom.pendingCount > 0 ? `${dom.pendingCount} pending` : "Healthy";
                return (
                  <Card
                    key={dom.id}
                    title={dom.name}
                    subtitle={`${dom.repo.split("/").pop() ?? dom.repo} · ${dom.trunk}`}
                    label={`Domain ${dom.name}`}
                    action={<Badge label={badgeText} color={badgeColor} />}
                  >
                    <Stack gap="xs">
                      <FieldRow label="LKGR SHA" value={shortSha(dom.lkgrSha)} />
                      <FieldRow label="Queue" value={`${dom.pendingCount} pending · ${domAttention} attention`} />
                      <FieldRow label="Last Action" value={dom.lastTickAction} />
                      <FieldRow label="Tier-2 Runs" value={String(dom.lastTickTier2Runs)} />
                      <FieldRow label="Doomed Promoted" value={dom.doomedPromoted ? "Yes (lkgr)" : "No"} muted={!dom.doomedPromoted} />
                      <Press
                        label={`Inspect ${dom.name} bundles`}
                        variant="outline"
                        onPress={() => onSelectDomain(dom.id)}
                      />
                    </Stack>
                  </Card>
                );
              })}
            </Grid>
          )}
        </Section>

        <Section title="Recent Tier-2 Ticks" subtitle="Central verification batches, incident syncs, and channel promotions" label="Tick History">
          {ticks.length === 0 ? (
            <EmptyState title="No ticks recorded yet" detail="Press Run Tier-2 Tick to verify pending bundles." />
          ) : (
            <Surface label="Tick Log" padding="sm">
              <Stack divided gap="sm">
                {[...ticks]
                  .sort((a, b) => b.seq - a.seq)
                  .slice(0, 8)
                  .map((tick) => (
                    <Stack
                      key={tick.id}
                      direction="row"
                      align="center"
                      label={`Tick #${tick.seq}`}
                      start={
                        <Stack gap="xs">
                          <Text size="sm" weight="bold">{`#${tick.seq} · ${tick.summary}`}</Text>
                          <Text size="xs" color="muted">{`${tick.action} · ${tick.serverUrl}`}</Text>
                        </Stack>
                      }
                      end={
                        <Stack direction="row" gap="xs" align="center">
                          {tick.doomedPromoted && <Badge label="LKGR Promoted" color="success" />}
                          {tick.incidentsSynced > 0 && <Badge label={`${tick.incidentsSynced} incidents`} color="danger" />}
                          <Badge label={`${tick.domainsPassed} passed`} color="info" />
                        </Stack>
                      }
                    />
                  ))}
              </Stack>
            </Surface>
          )}
        </Section>
        </Stack>
      </Surface>
    </Scroll>
  );
}
