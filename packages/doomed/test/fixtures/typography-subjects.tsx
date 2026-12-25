/** @jsxImportSource doomed */
// Pre-registered experimental subjects for the typography & visual hierarchy audit study:
// 10 Bad UI subjects (B1-B10) and 5 Clean Negative Control subjects (C1-C5).
import { app, Choice, DataTable, feature, Press, Stack, Surface as Box, Text, type Design, type Node } from "../../src";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { Surface } from "@doomed/ui/surface";

export interface ExperimentSubject {
  id: string;
  kind: "bad" | "clean";
  name: string;
  expectedRule?: string;
  width: number;
  height: number;
  design?: Design;
  isDark?: boolean;
  view: () => Node;
}

export function renderSubject(subject: ExperimentSubject): {
  surface: Surface;
  engine: Engine;
} {
  const Demo = feature("subject", {
    state: {},
    actions: { noop: { run: () => {} } },
    view: () => subject.view(),
  });
  const built = app({
    title: subject.id,
    features: [Demo],
    view: () => <Demo />,
  });
  const engine = new Engine(built);
  const surface = new Surface({
    metrics: estimatedMetrics,
    width: subject.width,
    height: subject.height,
    design: subject.design,
    isDark: subject.isDark ?? subject.design?.theme === "dark",
    render: () => engine.render(() => {}),
    draw() {},
    copy() {},
  });
  return { surface, engine };
}

export const BAD_SUBJECTS: readonly ExperimentSubject[] = [
  // B1: Long prose measure ("Wall of text") — ~130 chars/line across 4+ lines
  {
    id: "B1",
    kind: "bad",
    name: "Long prose measure (wall of text)",
    expectedRule: "type-measure-long",
    width: 1200,
    height: 700,
    view: () => (
      <Stack gap="md">
        <Text role="heading" size="xl">
          System Architecture Notes
        </Text>
        <Text>
          When body copy stretches unchecked across a wide desktop monitor without a column measure constraint, the
          human eye loses its horizontal anchor during the return sweep from the end of one line back to the beginning
          of the next line, causing repeated line skips and measurable drops in reading fluency. Designers and
          typographers have empirically established that comfortable prose measures sit between forty-five and
          seventy-five characters per line, with WCAG 1.4.8 setting an upper bound of eighty characters per line for
          continuous Latin prose paragraphs across modern web and desktop applications.
        </Text>
      </Stack>
    ),
  },

  // B2: Inverted heading hierarchy — heading smaller than body copy in same section
  {
    id: "B2",
    kind: "bad",
    name: "Inverted heading hierarchy",
    expectedRule: "hierarchy-inverted",
    width: 720,
    height: 500,
    view: () => (
      <Stack maxWidth={540} gap="md">
        <Text role="heading" size="sm">
          Quarterly Architecture Overview
        </Text>
        <Text size="lg">
          The rendering pipeline compiles semantic components into deterministic frames for native Metal and web hosts
          with repeatable layout bounds.
        </Text>
      </Stack>
    ),
  },

  // B3: Floating / inverted heading proximity (Gestalt violation: gapBefore < gapAfter)
  {
    id: "B3",
    kind: "bad",
    name: "Inverted heading proximity (Gestalt)",
    expectedRule: "hierarchy-heading-proximity",
    width: 720,
    height: 550,
    view: () => (
      <Stack maxWidth={540} gap="xs">
        <Stack gap="lg">
          <Text role="heading" size="lg">
            First Section Title
          </Text>
          <Text>
            This paragraph concludes the first topic cleanly and sits immediately above the second section heading with
            only a tiny four pixel gap.
          </Text>
        </Stack>
        <Stack gap="lg">
          <Text role="heading" size="lg">
            Second Section Title
          </Text>
          <Text>
            This paragraph belongs to the second section, yet a huge twenty-four pixel gap pushes it away from its own
            heading.
          </Text>
        </Stack>
      </Stack>
    ),
  },

  // B4: Flat monotone hierarchy ("Grey soup") — 6 text blocks, identical size/weight/color
  {
    id: "B4",
    kind: "bad",
    name: "Flat monotone hierarchy (grey soup)",
    expectedRule: "hierarchy-flat",
    width: 720,
    height: 600,
    view: () => (
      <Stack maxWidth={520} gap="md">
        <Text>Release Notes Version Four</Text>
        <Text>Published December Twenty Fourth</Text>
        <Text>Performance Improvements</Text>
        <Text>
          Frame layout now caches glyph runs between redraws so incremental edits update only the affected subtrees in
          constant time.
        </Text>
        <Text>Migration Details</Text>
        <Text>
          Existing workspaces continue to load without configuration changes while newly generated screens opt into
          stricter layout checks.
        </Text>
      </Stack>
    ),
  },

  // B5: Emphasis dilution ("Shouting") — >50% of body text area is bold or accent
  {
    id: "B5",
    kind: "bad",
    name: "Emphasis dilution (all bold / accent)",
    expectedRule: "hierarchy-emphasis-dilution",
    width: 720,
    height: 600,
    view: () => (
      <Stack maxWidth={520} gap="md">
        <Text role="heading" size="xl">
          Important Account Notice
        </Text>
        <Text weight="bold" color="accent">
          Every single detail in this primary summary block has been marked bold and colored with the primary accent to
          demand urgent attention.
        </Text>
        <Text weight="bold">
          All secondary instructions in this following paragraph are also rendered completely bold so nothing on the
          screen can visually rest.
        </Text>
        <Text weight="bold" color="warning">
          Even the third explanatory block shouts in bold warning ink across multiple sentences, eliminating any focal
          contrast.
        </Text>
        <Text color="muted" size="sm">
          Footer reference ID 4092
        </Text>
      </Stack>
    ),
  },

  // B6: Type-scale sprawl — 8 distinct non-code rendered styles in one view
  {
    id: "B6",
    kind: "bad",
    name: "Type-scale sprawl (8 competing styles)",
    expectedRule: "type-scale-sprawl",
    width: 720,
    height: 650,
    view: () => (
      <Stack maxWidth={540} gap="sm">
        <Text size="xl" weight="bold" serif>
          Editorial Display Banner
        </Text>
        <Text size="xl" italic>
          Slanted Alternate Hero
        </Text>
        <Text size="lg" weight="bold">
          Bold Sans Section Title
        </Text>
        <Text size="lg" serif italic>
          Italic Serif Subhead
        </Text>
        <Text size="md" weight="bold" italic>
          Bold Italic Callout Copy
        </Text>
        <Text size="md">Regular Sans Body Text</Text>
        <Text size="sm" weight="bold" serif>
          Small Bold Serif Label
        </Text>
        <Text size="xs" italic color="muted">
          Tiny Italic Footnote
        </Text>
      </Stack>
    ),
  },

  // B7: Cramped line-height (leading suffocation)
  {
    id: "B7",
    kind: "bad",
    name: "Cramped line-height (tight leading)",
    expectedRule: "type-leading-tight",
    width: 680,
    height: 500,
    design: {
      controls: {
        lineHeight: { text: 1.05, heading: 0.98 },
      },
    },
    view: () => (
      <Stack maxWidth={440} gap="md">
        <Text role="heading" size="lg">
          A Multi-Line Display Heading Whose Ascenders And Descenders Collide Vertically
        </Text>
        <Text>
          When body line height is compressed close to the font size, vertical inter-line spacing vanishes and readers
          repeatedly jump onto the wrong line while scanning dense multi-line paragraphs across cards and settings
          screens.
        </Text>
      </Stack>
    ),
  },

  // B8: APCA perceptual contrast blind spot (passes WCAG 2.2 AA >= 4.5:1, fails APCA)
  // Dark mode: #81817b on #181816 has WCAG ~4.54:1 (passes AA) yet APCA |Lc| ~34 (fails body/small floor!)
  // Plus Light mode vivid orange card: #111111 on #ff7a00 has WCAG ~7.23:1 (passes AAA) yet APCA Lc ~53 (fails small/body silver!)
  {
    id: "B8",
    kind: "bad",
    name: "APCA contrast blind spot (passes WCAG 2.x)",
    expectedRule: "type-apca-contrast",
    width: 720,
    height: 500,
    design: {
      theme: "dark",
      color: {
        background: { light: 0xf5f4f0, dark: 0x181816 },
        surface: { light: 0xffffff, dark: 0x181816 },
        text: { light: 0x181816, dark: 0xf2f2ee },
        muted: { light: 0x64635c, dark: 0x81817b },
      },
    },
    isDark: true,
    view: () => (
      <Stack maxWidth={520} gap="md">
        <Text role="heading" size="lg">
          Dark Mode Status Panel
        </Text>
        <Text size="xs" color="muted">
          This twelve pixel dark-mode caption technically clears WCAG 2.2 AA at 4.54:1 contrast, yet its polarity-aware
          APCA perceptual contrast drops around Lc 34, making continuous reading noticeably strained.
        </Text>
      </Stack>
    ),
  },

  // B9: Orphan / widow final line — 4 lines ending in a tiny dangling single word
  {
    id: "B9",
    kind: "bad",
    name: "Widow final line (single dangling word)",
    expectedRule: "type-widow-line",
    width: 620,
    height: 500,
    view: () => (
      <Stack maxWidth={480} gap="md">
        <Text role="heading" size="lg">
          Typography Rhythm Check
        </Text>
        <Text>
          Good editorial composition keeps paragraph rags balanced so the final line carries enough visual mass to
          anchor the entire paragraph block cleanly rather than stranding one now.
        </Text>
      </Stack>
    ),
  },

  // B10: Metamorphic 200% text-scale collapse — passes 1.0x cleanly, clips at 2.0x inside a narrow fixed-width container.
  // Note: Doomed's intrinsic row-wrap, Press-wrap, and Choice vertical stacking prevented overflow in unconstrained containers;
  // a narrow maxWidth container (like a sidebar/card) still clips single-line Choice labels at 200% text scale.
  {
    id: "B10",
    kind: "bad",
    name: "200% text-scale clip (narrow Choice card)",
    expectedRule: "text-scale-overflow",
    width: 360,
    height: 280,
    view: () => (
      <Stack gap="md">
        <Text role="heading" size="lg">
          Workspace
        </Text>
        <Box maxWidth={160} padding="sm">
          <Choice
            label="Section"
            value="overview"
            options={[
              { value: "overview", label: "Overview" },
              { value: "deploys", label: "Deployments" },
              { value: "settings", label: "Settings" },
            ]}
            onChange={() => {}}
          />
        </Box>
      </Stack>
    ),
  },
];

const DASHBOARD_COLUMNS = [
  { key: "service", label: "Service", sortable: true },
  { key: "region", label: "Region", sortable: true },
  { key: "p99", label: "p99 ms", sortable: true },
  { key: "status", label: "Status", sortable: true },
];

const DASHBOARD_ROWS = [
  {
    id: "api",
    service: "Gateway API",
    region: "us-east",
    p99: "18 ms",
    status: "Healthy",
  },
  {
    id: "sync",
    service: "Sync Worker",
    region: "eu-west",
    p99: "24 ms",
    status: "Healthy",
  },
  {
    id: "edge",
    service: "Edge Cache",
    region: "ap-south",
    p99: "11 ms",
    status: "Healthy",
  },
  {
    id: "auth",
    service: "Token Signer",
    region: "us-west",
    p99: "15 ms",
    status: "Healthy",
  },
];

export const CLEAN_CONTROLS: readonly ExperimentSubject[] = [
  // C1: Clean editorial article
  {
    id: "C1",
    kind: "clean",
    name: "Clean editorial article",
    width: 960,
    height: 700,
    view: () => (
      <Stack maxWidth={540} gap="lg">
        <Stack gap="xs">
          <Text role="heading" size="xl">
            Designing Deterministic Interfaces
          </Text>
          <Text size="sm" color="muted">
            Engineering Monograph · 6 min read
          </Text>
        </Stack>
        <Stack gap="sm">
          <Text role="heading" size="lg">
            Why Hierarchy Needs Geometry
          </Text>
          <Text>
            Readable interfaces establish clear visual tiers through restrained scale ratios, generous section breaks,
            and focused prose columns that guide the eye naturally from headline to supporting explanation.
          </Text>
        </Stack>
        <Stack gap="sm">
          <Text role="heading" size="lg">
            Verification Without Fragile Pixels
          </Text>
          <Text>
            Inspecting the rendered line geometry directly lets automated tests confirm measure, vertical rhythm, and
            perceptual contrast reliably across platforms without flaky screenshot comparisons.
          </Text>
        </Stack>
      </Stack>
    ),
  },

  // C2: Clean dense dashboard / DataTable
  {
    id: "C2",
    kind: "clean",
    name: "Clean dense dashboard + DataTable",
    width: 960,
    height: 600,
    view: () => (
      <Stack gap="lg">
        <Text role="heading" size="lg">
          Cluster Telemetry
        </Text>
        <Stack direction="row" gap="md">
          <Box width="fill" padding="md">
            <Stack gap="xs">
              <Text size="xs" color="muted">
                Requests / sec
              </Text>
              <Text size="lg" weight="bold">
                14,280
              </Text>
            </Stack>
          </Box>
          <Box width="fill" padding="md">
            <Stack gap="xs">
              <Text size="xs" color="muted">
                Error Rate
              </Text>
              <Text size="lg" weight="bold">
                0.02%
              </Text>
            </Stack>
          </Box>
          <Box width="fill" padding="md">
            <Stack gap="xs">
              <Text size="xs" color="muted">
                Active Regions
              </Text>
              <Text size="lg" weight="bold">
                4
              </Text>
            </Stack>
          </Box>
        </Stack>
        <DataTable id="services" label="Services" columns={DASHBOARD_COLUMNS} rows={DASHBOARD_ROWS} />
      </Stack>
    ),
  },

  // C3: Clean minimal utility screen
  {
    id: "C3",
    kind: "clean",
    name: "Clean minimal utility screen",
    width: 500,
    height: 400,
    view: () => (
      <Stack gap="md">
        <Text role="heading" size="lg">
          Clean Screen
        </Text>
        <Press label="Increment (0)" color="accent" onPress={() => {}} />
      </Stack>
    ),
  },

  // C4: Clean code viewer (mono + syntax highlighting + long lines)
  {
    id: "C4",
    kind: "clean",
    name: "Clean code viewer (syntax highlighted)",
    width: 960,
    height: 600,
    view: () => (
      <Stack gap="md">
        <Text role="heading" size="lg">
          layout.ts
        </Text>
        <Box color="surfaceLow" padding="md">
          <Stack gap="xs">
            <Text mono size="sm">
              <Text color="keyword">export function</Text> <Text color="function">measureBlock</Text>(
              <Text color="type">Element</Text> node, maxWidth: <Text color="type">number</Text>, fallbackTolerance:{" "}
              <Text color="type">number</Text> = <Text color="number">0.5</Text>) {"{"}
            </Text>
            <Text mono size="sm">
              {"  "}
              <Text color="comment">
                // Preserve exact horizontal code alignment even when lines exceed eighty characters for clarity
              </Text>
            </Text>
            <Text mono size="sm">
              {"  "}
              <Text color="keyword">const</Text> label ={" "}
              <Text color="string">"deterministic-headless-surface-layout-frame-verification-snapshot-identifier"</Text>
              ;
            </Text>
            <Text mono size="sm">
              {"  "}
              <Text color="keyword">return</Text> {"{"} label, width: maxWidth + fallbackTolerance {"}"};
            </Text>
            <Text mono size="sm">
              {"}"}
            </Text>
          </Stack>
        </Box>
      </Stack>
    ),
  },

  // C5: Clean dark-mode marketing / card grid
  {
    id: "C5",
    kind: "clean",
    name: "Clean dark-mode card grid",
    width: 960,
    height: 600,
    design: { theme: "dark" },
    isDark: true,
    view: () => (
      <Stack gap="lg">
        <Stack maxWidth={540} gap="sm">
          <Text role="heading" size="xl">
            Built for Fast Teams
          </Text>
          <Text>
            Deterministic layouts, native rendering speed, and headless verification in one unified TypeScript engine.
          </Text>
        </Stack>
        <Stack direction="row" gap="md">
          <Box width="fill" padding="md">
            <Stack gap="xs">
              <Text role="heading" size="lg">
                Local First
              </Text>
              <Text>State stays responsive offline and synchronizes cleanly once connectivity returns.</Text>
              <Text size="sm" color="muted">
                Zero latency mutations
              </Text>
            </Stack>
          </Box>
          <Box width="fill" padding="md">
            <Stack gap="xs">
              <Text role="heading" size="lg">
                Auditable Frames
              </Text>
              <Text>Every frame exposes exact text metrics, contrast, and target geometry headlessly.</Text>
              <Text size="sm" color="muted">
                CI ready out of the box
              </Text>
            </Stack>
          </Box>
        </Stack>
        <Stack direction="row" gap="sm">
          <Press label="Get Started" color="accent" onPress={() => {}} />
        </Stack>
      </Stack>
    ),
  },
];

export const ALL_SUBJECTS: readonly ExperimentSubject[] = [...BAD_SUBJECTS, ...CLEAN_CONTROLS];
