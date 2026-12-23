// Pure Bundle Detail Inspector with Tabs (Overview, Receipts, Handoff & Diff, Replay Artifact).
import { Badge, Banner, Card, Divider, EmptyState, FieldRow, Input, Press, Scroll, Stack, Surface, Tabs, Text } from "doomed";
import type { BundleStateName, QuarantineActionName } from "../sync";
import { legalActionsFor, providerSignal, shortSha, stateLabel, stateSignal, trustTierLabel } from "./helpers";

export interface BundleRecord {
  id: string;
  domain: string;
  repo: string;
  commitSha: string;
  parentSha: string;
  treeSha: string;
  testSuiteSha: string;
  state: BundleStateName;
  irreversible: boolean;
  entangled: boolean;
  fixAttempts: number;
  maxFixAttempts: number;
  receiptDiverged: boolean;
  intent: string;
  author: string;
  agent: string;
  threadId: string;
  source: string;
  transcriptPreview: string;
  culpritDiff: string;
  trunkDiff: string;
  replayArtifact: string;
  linkedReleaseApp: string;
  linkedReleaseVersion: number;
  lastNote: string;
}

export interface ReceiptRecord {
  id: string;
  bundleId: string;
  checkName: string;
  command: string;
  provider: "doomed" | "blood-k2" | "shell";
  trustTier: "self_reported" | "harness_attested" | "central_trusted";
  exitCode: number;
  durationMs: number;
  runnerId: string;
  signaturePreview: string;
  verdictDigest: string;
  logTail: string;
}

export function BundleDetailPane({
  bundle,
  receipts,
  activeTab,
  note,
  error,
  onTabChange,
  onNoteChange,
  onTransition,
}: {
  bundle: BundleRecord | null;
  receipts: readonly ReceiptRecord[];
  activeTab: string;
  note: string;
  error: string;
  onTabChange: (tab: string) => void;
  onNoteChange: (note: string) => void;
  onTransition: (action: QuarantineActionName) => void;
}) {
  if (!bundle) {
    return (
      <Surface color="surfaceLow" border="none" radius="none" padding="md" height="fill">
        <Stack height="fill" align="center">
          <EmptyState title="Select a ChangeBundle" detail="Pick a bundle from the left queue to inspect its receipts, handoff context, and state transitions." />
        </Stack>
      </Surface>
    );
  }

  const actions = legalActionsFor(bundle.state, bundle.fixAttempts, bundle.maxFixAttempts);

  const overviewTab = (
    <Stack gap="md" label="Overview Tab">
      <Card title="Layer 0 Intent & Identity" label="Bundle Identity">
        <Stack gap="xs">
          <Text size="md">{bundle.intent}</Text>
          <Divider />
          <FieldRow label="Bundle ID" value={bundle.id} />
          <FieldRow label="Domain / Repo" value={`${bundle.domain} · ${bundle.repo}`} />
          <FieldRow label="Commit SHA" value={shortSha(bundle.commitSha)} />
          <FieldRow label="Parent SHA" value={shortSha(bundle.parentSha)} />
          <FieldRow label="Tree / Test Suite" value={`${shortSha(bundle.treeSha)} / ${shortSha(bundle.testSuiteSha)}`} />
          <FieldRow label="Author / Agent" value={`${bundle.author} via ${bundle.agent} (${bundle.source})`} />
          <FieldRow label="Thread ID" value={bundle.threadId || "none"} muted={!bundle.threadId} />
          <FieldRow label="Fix Attempts" value={`${bundle.fixAttempts} / ${bundle.maxFixAttempts}`} />
          <FieldRow
            label="Linked Doomed Release"
            value={bundle.linkedReleaseVersion > 0 ? `${bundle.linkedReleaseApp} v${bundle.linkedReleaseVersion}` : "Unlinked"}
            muted={bundle.linkedReleaseVersion <= 0}
          />
          {bundle.lastNote && <FieldRow label="Latest Note" value={bundle.lastNote} />}
        </Stack>
      </Card>

      <Card
        title="Quarantine & HIL Controls"
        subtitle={
          actions.length > 0
            ? "Applies Vein's formal apply_quarantine_action transition guard"
            : `State "${stateLabel(bundle.state)}" has no manual quarantine transitions`
        }
        label="Transition Controls"
      >
        <Stack gap="sm">
          {error && <Banner title="Transition Rejected" message={error} color="danger" />}
          {actions.length > 0 && (
            <Stack gap="sm">
              <Input
                label="Transition note"
                placeholder="Optional audit note for quarantine transition..."
                width="fill"
                value={note}
                onChange={onNoteChange}
              />
              <Stack direction="row" gap="sm" label="Quarantine Action Buttons">
                {actions.map((item) => (
                  <Press
                    key={item.action}
                    label={item.label}
                    color={item.color}
                    onPress={() => onTransition(item.action)}
                  />
                ))}
              </Stack>
            </Stack>
          )}
        </Stack>
      </Card>
    </Stack>
  );

  const receiptsTab = (
    <Stack gap="sm" label="Receipts Tab">
      {receipts.length === 0 ? (
        <EmptyState title="No receipts recorded" detail="Tier-1 edge and Tier-2 central receipts appear here once submitted." />
      ) : (
        receipts.map((r) => (
          <Card
            key={r.id}
            title={r.checkName}
            subtitle={`${r.command} · ${r.durationMs}ms · runner=${r.runnerId}`}
            label={`Receipt ${r.id}`}
            action={
              <Stack direction="row" gap="xs">
                <Badge label={r.provider} color={providerSignal(r.provider)} />
                <Badge label={trustTierLabel(r.trustTier)} color={r.trustTier === "central_trusted" ? "success" : "info"} />
                <Badge label={r.exitCode === 0 ? "PASS" : `EXIT ${r.exitCode}`} color={r.exitCode === 0 ? "success" : "danger"} />
              </Stack>
            }
          >
            <Stack gap="xs">
              <FieldRow label="Verdict Digest" value={r.verdictDigest || "none"} />
              <FieldRow label="Signature" value={r.signaturePreview} muted />
              <Surface color="surfaceHigh" padding="sm" radius="sm" label={`Log ${r.id}`}>
                <Text size="xs" mono>{r.logTail || "(empty log tail)"}</Text>
              </Surface>
            </Stack>
          </Card>
        ))
      )}
    </Stack>
  );

  const handoffTab = (
    <Stack gap="md" label="Handoff Tab">
      <Card title="Original Conversation Context (Layer 0)" subtitle={`thread=${bundle.threadId}`} label="Transcript Preview">
        <Text size="sm">{bundle.transcriptPreview || "No transcript preview attached."}</Text>
      </Card>
      <Card title="Culprit Diff" label="Culprit Diff">
        <Surface color="surfaceHigh" padding="sm" radius="sm">
          <Text size="xs" mono>{bundle.culpritDiff || "No culprit diff recorded (bundle is clean or not extracted)."}</Text>
        </Surface>
      </Card>
      <Card title="Trunk Diff Since Culprit" label="Trunk Diff">
        <Surface color="surfaceHigh" padding="sm" radius="sm">
          <Text size="xs" mono>{bundle.trunkDiff || "No subsequent trunk drift recorded."}</Text>
        </Surface>
      </Card>
    </Stack>
  );

  const replayTab = (
    <Stack gap="md" label="Replay Tab">
      {bundle.replayArtifact ? (
        <Card
          title="Deterministic Replay Artifact"
          subtitle={bundle.replayArtifact.startsWith("dm1_") ? "Doomed explore replay token" : "Redacted Doomed recording.jsonl"}
          label="Replay Artifact"
        >
          <Stack gap="sm">
            <Surface color="surfaceHigh" padding="sm" radius="sm">
              <Text size="xs" mono>
                {bundle.replayArtifact.startsWith("dm1_")
                  ? `doomed explore --replay ${bundle.replayArtifact}`
                  : `vein quarantine handoff ${bundle.id} -> save to dist/incident.jsonl -> doomed open dist/incident.jsonl`}
              </Text>
            </Surface>
            <Surface color="surfaceHigh" padding="sm" radius="sm">
              <Text size="xs" mono>{bundle.replayArtifact}</Text>
            </Surface>
          </Stack>
        </Card>
      ) : (
        <EmptyState
          title="No replay artifact attached"
          detail="Ingest a Doomed canary crash incident in Bridge & Incidents to attach deterministic recording.jsonl steps."
        />
      )}
    </Stack>
  );

  return (
    <Scroll label="Bundle Inspector Scroll" height="fill">
      <Surface color="surfaceLow" border="none" radius="none" padding="md" label="Bundle Inspector">
        <Stack gap="md">
        <Stack
          direction="row"
          align="center"
          start={
            <Stack gap="xs">
              <Text size="lg" role="heading">{shortSha(bundle.commitSha)}</Text>
              <Text size="sm" color="muted">{`${bundle.domain} · ${bundle.id}`}</Text>
            </Stack>
          }
          end={
            <Stack direction="row" gap="xs" align="center">
              <Badge label={stateLabel(bundle.state)} color={stateSignal(bundle.state)} />
              {bundle.irreversible && <Badge label="Irreversible" color="warning" />}
              {bundle.entangled && <Badge label="Entangled" color="warning" />}
              {bundle.receiptDiverged && <Badge label="Diverged" color="danger" />}
            </Stack>
          }
        />
        <Tabs
          id="bundle-inspector-tabs"
          label="Bundle Inspector Tabs"
          value={activeTab}
          onChange={onTabChange}
          items={[
            { id: "overview", label: "Overview", content: overviewTab },
            { id: "receipts", label: `Receipts (${receipts.length})`, content: receiptsTab },
            { id: "handoff", label: "Handoff & Diff", content: handoffTab },
            { id: "replay", label: "Replay", content: replayTab },
          ]}
        />
        </Stack>
      </Surface>
    </Scroll>
  );
}
