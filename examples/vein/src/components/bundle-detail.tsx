// One change: what it is, what can be done with it, its checks, and how to repeat its crash.
import { Banner, Button, EmptyState, FieldRow, Icon, Input, Scroll, Stack, Surface, Tabs, Text } from "doomed";
import type { BundleStateName, QuarantineActionName } from "../sync";
import { actionsFor, shortSha, STATES, TRUST } from "./helpers";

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

/** Text from a program, such as a log or a diff. */
function Output({ label, children }: { label: string; children: string }) {
  return (
    <Surface color="surfaceLow" padding={{ x: "md", y: "sm" }} label={label}>
      <Stack gap="none">
        {children.split("\n").map((line, i) => (
          <Text key={i} size="xs" mono color={/^\+(?!\+)/.test(line) ? "success" : /^-(?!-)/.test(line) ? "danger" : "text"}>{line || " "}</Text>
        ))}
      </Stack>
    </Surface>
  );
}

function Part({ title, children }: { title: string; children: any }) {
  return (
    <Stack gap="sm" label={title}>
      <Text weight="bold" role="heading">{title}</Text>
      {children}
    </Stack>
  );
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
  bundle: BundleRecord;
  receipts: readonly ReceiptRecord[];
  activeTab: string;
  note: string;
  error: string;
  onTabChange: (tab: string) => void;
  onNoteChange: (note: string) => void;
  onTransition: (action: QuarantineActionName) => void;
}) {
  const state = STATES[bundle.state];
  const actions = actionsFor(bundle.state, bundle.fixAttempts, bundle.maxFixAttempts);

  const details = (
    <Stack gap="xs" label="Details">
      <FieldRow label="Project" value={bundle.domain} />
      <FieldRow label="Repository" value={bundle.repo} />
      <FieldRow label="Commit" value={shortSha(bundle.commitSha)} />
      <FieldRow label="Based on" value={shortSha(bundle.parentSha)} />
      <FieldRow label="Written by" value={`${bundle.agent}, for ${bundle.author}`} />
      <FieldRow label="Tries to fix it" value={`${bundle.fixAttempts} of ${bundle.maxFixAttempts}`} />
      {bundle.irreversible && <FieldRow label="Can be undone" value="No" />}
      {bundle.entangled && <FieldRow label="Other changes depend on it" value="Yes" />}
      {bundle.linkedReleaseVersion > 0 && <FieldRow label="Release" value={`${bundle.linkedReleaseApp} ${bundle.linkedReleaseVersion}`} />}
      {bundle.lastNote && <FieldRow label="Last note" value={bundle.lastNote} />}
    </Stack>
  );

  const checks =
    receipts.length === 0 ? (
      <EmptyState title="No checks yet" />
    ) : (
      <Stack gap="lg" label="Checks">
        {receipts.map((r) => (
          <Stack key={r.id} gap="sm" label={r.checkName}>
            <Stack
              direction="row"
              start={
                <Stack direction="row" gap="sm" align="center">
                  <Icon name={r.exitCode === 0 ? "check" : "close"} color={r.exitCode === 0 ? "success" : "danger"} label={r.exitCode === 0 ? "Passed" : "Failed"} />
                  <Text weight="medium">{r.checkName}</Text>
                </Stack>
              }
              end={<Text size="sm" color="muted">{`${(r.durationMs / 1000).toFixed(1)} s, ${TRUST[r.trustTier]}`}</Text>}
            />
            <Output label={`Output of ${r.checkName}`}>{`$ ${r.command}\n${r.logTail}`}</Output>
          </Stack>
        ))}
      </Stack>
    );

  const context = (
    <Stack gap="lg" label="Context">
      {bundle.transcriptPreview && (
        <Part title="Conversation">
          <Text>{bundle.transcriptPreview}</Text>
        </Part>
      )}
      {bundle.culpritDiff && (
        <Part title="What it changed">
          <Output label="Diff">{bundle.culpritDiff}</Output>
        </Part>
      )}
      {bundle.trunkDiff && (
        <Part title="Landed after it">
          <Output label="Later commits">{bundle.trunkDiff}</Output>
        </Part>
      )}
      {!bundle.transcriptPreview && !bundle.culpritDiff && !bundle.trunkDiff && <EmptyState title="Nothing was saved with this change" />}
    </Stack>
  );

  const isToken = bundle.replayArtifact.startsWith("dm1_");
  const replay = bundle.replayArtifact ? (
    <Stack gap="lg" label="Replay">
      <Part title="Run this to repeat the crash">
        <Output label="Command">
          {isToken ? `doomed explore --replay ${bundle.replayArtifact}` : `vein quarantine handoff ${bundle.id} > incident.jsonl\ndoomed open incident.jsonl`}
        </Output>
      </Part>
      {!isToken && (
        <Part title="Recording">
          <Output label="Recording">{bundle.replayArtifact}</Output>
        </Part>
      )}
    </Stack>
  ) : (
    <EmptyState title="No recording" detail="A reported crash brings one." />
  );

  return (
    <Surface color="surface" border="none" radius="none" width="fill" height="fill" padding={{ x: "xl", y: "lg" }} label="Change">
      <Scroll height="fill" gap="lg">
        <Stack gap="sm">
          <Text size="lg" role="heading">{bundle.intent}</Text>
          <Stack direction="row" gap="sm" align="center">
            <Icon name={state.icon} color={state.color ?? "muted"} />
            <Text weight="medium">{state.label}</Text>
            <Text color="muted">{state.detail}</Text>
          </Stack>
        </Stack>
        {error && <Banner title="That didn't work" message={error} color="danger" />}
        {actions.length > 0 && (
          <Stack gap="sm" label="What to do">
            <Input label="Note" placeholder="Add a note (optional)" width="fill" value={note} onChange={onNoteChange} />
            <Stack direction="row" gap="sm">
              {actions.map(({ action, label }, i) => (
                <Button key={action} label={label} variant={i === 0 ? "solid" : "outline"} color={i === 0 ? "accent" : undefined} onPress={() => onTransition(action)} />
              ))}
            </Stack>
          </Stack>
        )}
        <Tabs
          id="change-tabs"
          label="About this change"
          value={activeTab}
          onChange={onTabChange}
          items={[
            { id: "overview", label: "Details", content: details },
            { id: "receipts", label: "Checks", content: checks },
            { id: "handoff", label: "Context", content: context },
            { id: "replay", label: "Replay", content: replay },
          ]}
        />
      </Scroll>
    </Surface>
  );
}
