/** @jsxImportSource doomed */
// Pre-registered Band-2 ("average human" perceptual craft / stylistic) bad UI subjects (S1-S5).
// Each subject is designed to pass all Band-1 structural/legibility checks cleanly (0 errors)
// while exhibiting a distinct perceptual craft flaw humans immediately notice.
import { Stack, Text } from "../../src";
import type { ExperimentSubject } from "./typography-subjects";

export const STYLISTIC_BAD_SUBJECTS: readonly ExperimentSubject[] = [
  // S1: Sub-JND near-miss font sizes (13px, 14px, 15px on one screen — 1px / 1.07x steps below Weber-Fechner JND)
  {
    id: "S1",
    kind: "bad",
    name: "Sub-JND near-miss font sizes (13/14/15px)",
    expectedRule: "style-near-miss-sizes",
    width: 720,
    height: 520,
    design: {
      text: { xs: 13, sm: 14, md: 15, lg: 24, xl: 34 },
    },
    view: () => (
      <Stack maxWidth={520} gap="lg">
        <Stack gap="xs">
          <Text role="heading" size="lg">
            Quarterly Engineering Review
          </Text>
          <Text size="sm" color="muted">
            Infrastructure and Core Runtime Summary
          </Text>
        </Stack>
        <Stack gap="sm">
          <Text size="md">
            Rendering throughput improved across every desktop target after moving shape batching into a dedicated
            command buffer pass.
          </Text>
          <Text size="xs" color="muted">
            Updated December 24 · Internal memo
          </Text>
        </Stack>
      </Stack>
    ),
  },

  // S2: Timid / weak headline punch (17px heading over 15px body = 1.13x — not inverted, yet feels flat)
  {
    id: "S2",
    kind: "bad",
    name: "Timid headline punch (17px over 15px = 1.13x)",
    expectedRule: "style-weak-headline",
    width: 720,
    height: 520,
    design: {
      text: { xs: 12, sm: 13, md: 15, lg: 17, xl: 20 },
    },
    view: () => (
      <Stack maxWidth={520} gap="lg">
        <Stack gap="sm">
          <Text role="heading" size="lg">
            System Release Architecture
          </Text>
          <Text>
            Every workspace module compiles ahead of time into a single deterministic bundle with repeatable layout
            coordinates across desktop hosts.
          </Text>
        </Stack>
        <Stack gap="sm">
          <Text role="heading" size="lg">
            Verification Strategy
          </Text>
          <Text>
            Automated checks run headlessly on each pull request so layout and typography issues get caught before human
            review begins.
          </Text>
        </Stack>
      </Stack>
    ),
  },

  // S3: Uncanny-valley alignment drift (stacked blocks starting 4px and 8px off the left rail without card borders)
  {
    id: "S3",
    kind: "bad",
    name: "Uncanny-valley alignment drift (Δ4px / Δ8px)",
    expectedRule: "style-alignment-near-miss",
    width: 720,
    height: 560,
    view: () => (
      <Stack maxWidth={540} gap="lg">
        <Stack gap="sm">
          <Text role="heading" size="xl">
            Design System Notes
          </Text>
          <Text>
            Clean vertical grids align every primary text rail cleanly so the reader's eye drops straight down the left
            edge without visual jitter.
          </Text>
        </Stack>
        <Stack padding={{ x: "xs", y: "none" }} gap="sm">
          <Text role="heading" size="lg">
            Slightly Indented Section
          </Text>
          <Text>
            This entire section sits four pixels to the right of the headline above due to an accidental extra small
            padding wrapper.
          </Text>
        </Stack>
        <Stack padding={{ x: "sm", y: "none" }} gap="sm">
          <Text role="heading" size="lg">
            Drifted Further Right
          </Text>
          <Text>
            This third section drifts eight pixels off the main rail, creating a jagged stair-step left margin that
            feels unfinished.
          </Text>
        </Stack>
      </Stack>
    ),
  },

  // S4: Color / ink clutter ("Rainbow UI" — 6 distinct non-code ink colors on one screen while staying <50% signal area)
  {
    id: "S4",
    kind: "bad",
    name: "Color / ink clutter (6 competing ink hues)",
    expectedRule: "style-color-clutter",
    width: 720,
    height: 600,
    view: () => (
      <Stack maxWidth={540} gap="md">
        <Text role="heading" size="xl">
          Workspace Status Digest
        </Text>
        <Text>
          Core sync pipelines remained healthy overnight across regional replicas while incremental snapshot compaction
          completed within target budgets.
        </Text>
        <Text>
          Automated telemetry verified zero dropped frames and consistent memory bounds across every monitored desktop
          session throughout the morning window.
        </Text>
        <Stack direction="row" gap="md">
          <Text size="sm" color="muted">
            Synced 2m ago
          </Text>
          <Text size="sm" color="accent">
            Primary
          </Text>
          <Text size="sm" color="info">
            Docs
          </Text>
          <Text size="sm" color="warning">
            Beta
          </Text>
          <Text size="sm" color="danger">
            Deprecated
          </Text>
          <Text size="sm" color="success">
            Online
          </Text>
        </Stack>
      </Stack>
    ),
  },

  // S5: Cramped / suffocating text density (> 35% of viewport filled wall-to-wall with text ink)
  {
    id: "S5",
    kind: "bad",
    name: "Cramped wall-to-wall ink density (>35%)",
    expectedRule: "style-density-cramped",
    width: 640,
    height: 440,
    design: {
      page: 4,
    },
    view: () => (
      <Stack gap="xs">
        <Text role="heading" size="lg">
          Dense Operations Runbook
        </Text>
        <Text>
          When an entire viewport is packed from edge to edge with zero outer margins and minimal gaps between dense
          blocks, readers feel immediate visual fatigue because there is nowhere for the eye to rest or segment groups
          cleanly.
        </Text>
        <Text>
          Balanced interfaces reserve generous outer margins and breathing space between sections so typography floats
          comfortably inside its frame rather than pressing hard against the window borders on all four sides
          simultaneously.
        </Text>
        <Text>
          Adding a third packed paragraph directly beneath the second pushes total text ink coverage past thirty-five
          percent of the entire viewport canvas, creating the unmistakable cramped wall-of-copy sensation every human
          immediately flags.
        </Text>
        <Text size="sm" color="muted">
          Supplemental operational notes continue straight into the bottom edge without leaving any structural
          whitespace cushion around the footer metadata block or summary lines.
        </Text>
      </Stack>
    ),
  },
];
