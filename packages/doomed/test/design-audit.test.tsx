/** @jsxImportSource doomed */
// Tests for Layer 1 pit-of-success defaults, Layer 2 experimental `auditDesign()` rules, APCA/CVD/geometry math, and Phase 0 DBT eval stats.
import { describe, expect, test } from "bun:test";
import {
  app,
  Badge,
  Button,
  Canvas,
  type Design,
  feature,
  fromPalette,
  Input,
  type Node,
  Press,
  Stack,
  Surface as Card,
  Text,
} from "../src";
import {
  auditDesign,
  calcAPCA,
  CORE_DESIGN_RULES,
  findCvdCollisions,
  formatDesignAudit,
  isDarkHalation,
  minApcaLc,
  oklabDeltaE,
  simulateCvd,
} from "../src/experimental";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { Surface } from "@doomed/ui/surface";
import { isBox, type Shape } from "@doomed/window";
import {
  fitDavidsonBradleyTerry,
  fractionalFactorialMainEffects,
  krippendorffAlphaNominal,
  resolveSwapConsistent,
  summarizeDbt,
  type PairwiseVote,
} from "../../../tools/eval-ui/stats";
import { analyzePerceptualPng } from "../../../tools/eval-ui/perceptual";
import { renderScreenshotBytes } from "@doomed/cli/agent/screenshot";

function makeSurface(view: () => Node, { width = 1000, height = 700, design = { page: 0 } as Design, isDark = false } = {}) {
  const Page = feature("page", { state: {}, actions: {}, view });
  const engine = new Engine(app({ title: "Audit", features: [Page], view: () => <Page /> }));
  let shapes: Shape[] = [];
  const surface = new Surface({
    metrics: estimatedMetrics,
    width,
    height,
    design,
    isDark,
    render: () => engine.render(() => {}),
    draw: (drawn) => void (shapes = drawn),
    copy() {},
  });
  surface.draw();
  return { surface, shapes };
}

describe("Layer 1: Pit-of-success engine defaults", () => {
  test("automatically clamps nested Surface radius concentrically when parent padding enters corner arc", () => {
    const { shapes } = makeSurface(() => (
      <Card radius="lg" padding="sm">
        <Card padding="sm">
          <Text>Inner</Text>
        </Card>
      </Card>
    ));
    const boxes = shapes.filter(isBox);
    // Outer is radius="lg" (16px), padding="sm" (8px), border 1px => concentric cap = 16 - 8 - 1 = 7px (instead of pinched 12px!).
    expect(boxes[0]!.radius).toBe(16);
    expect(boxes[1]!.radius).toBe(7);
  });

  test("preserves normal child button radius when outer padding is larger than outer radius", () => {
    const { shapes } = makeSurface(() => (
      <Card radius="md" padding="md">
        <Press label="Save" onPress={() => {}} />
      </Card>
    ));
    const boxes = shapes.filter(isBox);
    expect(boxes[0]!.radius).toBe(12);
    expect(boxes[1]!.radius).toBe(8); // padding=16 >= radius=12 -> button keeps crisp 8px radius
  });

  test("caps multi-line Text width ergonomically when `prose` is set", () => {
    const longText =
      "Local-first software keeps user data on the device first so edits happen instantaneously without waiting for network round-trips or cloud outages to resolve.";
    const { surface: wide } = makeSurface(() => <Text>{longText}</Text>, { width: 1200 });
    const { surface: prose } = makeSurface(() => <Text prose>{longText}</Text>, { width: 1200 });
    const wideMaxX = Math.max(...wide.shapes().map((s) => s.x + ("width" in s ? (s.width ?? 0) : 0)));
    const proseMaxX = Math.max(...prose.shapes().map((s) => s.x + ("width" in s ? (s.width ?? 0) : 0)));
    expect(proseMaxX).toBeLessThan(600);
    expect(wideMaxX).toBeGreaterThan(proseMaxX + 200);
  });

  test("fromPalette guards dark-mode text against blinding halation (|Lc| < 104)", () => {
    const d = fromPalette({ background: 0x000000, text: 0xffffff, accent: 0x60a5fa });
    expect(isDarkHalation(d.color!.text!.dark, d.color!.background!.dark)).toBe(false);
    expect(Math.abs(calcAPCA(d.color!.text!.dark, d.color!.background!.dark))).toBeGreaterThanOrEqual(85);
  });

  test("Badge accepts children as well as label, and boolean Text mark does not crash", () => {
    const { shapes } = makeSurface(() => (
      <Stack gap="sm">
        <Badge color="accent">Recommended</Badge>
        <Badge label="Pro" color="info" />
        <Text>
          <Text mark={true as any} color="warning">Highlighted diff</Text>
        </Text>
      </Stack>
    ));
    const rendered = shapes.filter((s) => "text" in s).map((t) => (t as any).text);
    expect(rendered).toContain("Recommended");
    expect(rendered).toContain("Pro");
    expect(rendered).toContain("Highlighted diff");
  });
});

describe("Layer 2: APCA, Machado CVD & auditDesign() mechanical checks", () => {
  test("APCA accurately scores polarity, font thresholds, and dark halation", () => {
    expect(calcAPCA(0x181816, 0xf5f4f0)).toBeGreaterThan(95);
    expect(calcAPCA(0xf2f2ee, 0x121211)).toBeLessThan(-90);
    expect(isDarkHalation(0xffffff, 0x000000)).toBe(true);
    expect(isDarkHalation(0xf2f2ee, 0x121211)).toBe(false);
    expect(minApcaLc(12, false)).toBeGreaterThan(minApcaLc(24, true));
  });

  test("Machado (2009) CVD detects red/green signal collisions when luminance matches", () => {
    // Classic iso-luminant red vs green collapse under deuteranopia/protanopia
    const red = 0xc0392b;
    const green = 0x5c8a2f;
    expect(oklabDeltaE(red, green)).toBeGreaterThan(0.15);
    const simulatedDelta = oklabDeltaE(simulateCvd(red, "deuteranopia"), simulateCvd(green, "deuteranopia"));
    expect(simulatedDelta).toBeLessThan(0.06);
    const collisions = findCvdCollisions([
      ["danger", red],
      ["success", green],
    ]);
    expect(collisions.length).toBe(1);
    expect(collisions[0]!.pair).toEqual(["danger", "success"]);
  });

  test("catches hierarchy, color, typography, geometry, and microcopy anti-patterns with admissible-alternative fixes", () => {
    const noop = () => {};
    const longLine =
      "This single paragraph stretches across a very wide viewport without any prose measure constraint, forcing the reader's eyes to scan well over one hundred characters per line before hunting back for the start of the next line. End.";
    const { surface } = makeSurface(
      () => (
        <Stack gap="sm">
          {/* Missing role="heading", multiple accent primary actions, nested bordered Surface, generic CTAs, empty Canvas spacer */}
          <Stack direction="row" gap="sm">
            <Button label="Submit" color="accent" onPress={noop} />
            <Button label="userProfile_save" color="accent" onPress={noop} />
          </Stack>
          <Card radius="lg" padding="sm">
            <Card radius="lg" padding="sm">
              <Text>TODO: replace placeholder</Text>
            </Card>
          </Card>
          {/* Equal inner & outer gaps (Zahn Gestalt ratio = 1.0) */}
          <Stack gap="sm" label="Form">
            <Stack gap="sm">
              <Text size="sm">Name</Text>
              <Input label="Name" value="" onChange={noop} />
            </Stack>
            <Stack gap="sm">
              <Text size="sm">Email</Text>
              <Input label="Email" value="" onChange={noop} />
            </Stack>
          </Stack>
          <Text>{longLine}</Text>
          <Canvas label="Spacer" width={100} height={40} plain shapes={[]} />
        </Stack>
      ),
      { width: 1200, height: 800, design: { page: 0, color: { background: { light: 0xffffff, dark: 0x000000 }, text: { light: 0x181816, dark: 0xffffff } } }, isDark: true },
    );

    const findings = auditDesign(surface);
    const rules = new Set(findings.map((f) => f.rule));
    expect(rules.has("multiple-primary-actions")).toBe(true);
    expect(rules.has("nested-bordered-surface")).toBe(true);
    expect(rules.has("heading-hierarchy")).toBe(true);
    expect(rules.has("concentric-radius-mismatch")).toBe(true);
    expect(rules.has("gestalt-proximity-ratio")).toBe(true);
    expect(rules.has("prose-measure")).toBe(true);
    expect(rules.has("vague-or-jargon-label")).toBe(true);
    expect(rules.has("placeholder-or-spacer-hack")).toBe(true);
    // Anti-Goodhart: apca-contrast fix must never nudge models to bold entire paragraphs.
    for (const f of findings.filter((x) => x.rule === "apca-contrast")) {
      expect(f.fix).not.toContain('weight="medium"');
    }
    expect(rules.has("dark-halation")).toBe(true);

    // Every single finding must supply a non-empty admissible-alternative fix (VeriHarness pattern).
    for (const f of findings) {
      expect(f.fix.trim().length).toBeGreaterThan(10);
    }
    expect(formatDesignAudit(findings)).toContain("fix:");
  });

  test("stays quiet on a clean, well-composed screen (<10% false positive discipline)", () => {
    const noop = () => {};
    const { surface } = makeSurface(
      () => (
        <Stack gap="lg" padding="md">
          <Stack direction="row" spread align="center">
            <Stack gap="xs">
              <Text role="heading" size="lg">
                Workspace Settings
              </Text>
              <Text size="sm" color="muted" prose>
                Manage your workspace name, billing contact, and notification defaults.
              </Text>
            </Stack>
            <Button label="Save Changes" color="accent" onPress={noop} />
          </Stack>
          <Card padding="md">
            <Stack gap="md" label="Details">
              <Stack gap="xs">
                <Text size="sm" weight="medium">
                  Workspace Name
                </Text>
                <Input label="Workspace Name" value="Acme Studio" onChange={noop} />
              </Stack>
              <Stack gap="xs">
                <Text size="sm" weight="medium">
                  Support Email
                </Text>
                <Input label="Support Email" value="team@acme.example" onChange={noop} />
              </Stack>
              <Stack direction="row" gap="sm" align="center">
                <Badge label="Active" color="success" />
                <Button label="Export Settings" variant="outline" onPress={noop} />
              </Stack>
            </Stack>
          </Card>
        </Stack>
      ),
      { width: 960, height: 600 },
    );

    const findings = auditDesign(surface, { disable: ["dead-space-void"] });
    expect(findings).toEqual([]);
  });

  test("preset='core' restricts always-on findings to CORE_DESIGN_RULES", () => {
    const noop = () => {};
    const { surface } = makeSurface(() => (
      <Stack gap="md">
        <Text role="heading" size="lg">Settings</Text>
        <Button label="Submit" color="accent" onPress={noop} />
        <Card>
          <Card>
            <Text>Nested card</Text>
          </Card>
        </Card>
      </Stack>
    ));
    const core = auditDesign(surface, { preset: "core" });
    const full = auditDesign(surface, { preset: "full" });
    expect(core.every((f) => CORE_DESIGN_RULES.has(f.rule))).toBe(true);
    expect(core.some((f) => f.rule === "nested-bordered-surface")).toBe(true);
    expect(core.some((f) => f.rule === "vague-or-jargon-label")).toBe(false);
    expect(full.some((f) => f.rule === "vague-or-jargon-label")).toBe(true);
  });

  test("AIM/Reinecke pixel perceptual scorer decodes Doomed PNGs and computes clutter, colorfulness, and contrast", async () => {
    const Page = feature("page", {
      state: {},
      actions: {},
      view: () => (
        <Stack gap="md" padding="lg">
          <Text role="heading" size="xl">Workspace Overview</Text>
          <Text color="muted">Calm layout with clear figure-ground contrast and breathing room.</Text>
          <Button label="Create Project" color="accent" onPress={() => {}} />
        </Stack>
      ),
    });
    const engine = new Engine(app({ title: "Perceptual", features: [Page], view: () => <Page /> }));
    const png = await renderScreenshotBytes(engine, { id: "t", name: "t", version: "0.1.0", entry: "", window: { width: 640, height: 400 } }, false, "png");
    const m = analyzePerceptualPng(png);
    expect(m.colorfulness).toBeGreaterThan(2);
    expect(m.edgeDensity).toBeGreaterThan(0.005);
    expect(m.whitespaceRatio).toBeGreaterThan(0.5);
    expect(m.figureGroundContrast).toBeGreaterThan(0.1);
    expect(m.visualClutterBits).toBeGreaterThan(0);
  });
});

describe("Phase 0: Eval statistics (Davidson–Bradley–Terry, swap consistency, Krippendorff alpha, ablations)", () => {
  test("cancels position bias via swap consistency and ranks arms accurately with DBT", () => {
    expect(resolveSwapConsistent("A", "B")).toBe("A"); // consistent: Left in forward == Right in swapped
    expect(resolveSwapConsistent("A", "A")).toBe("tie"); // position bias -> collapsed to tie

    const votes: PairwiseVote[] = [
      { promptId: "p1", armA: "arm0", armB: "arm1", winner: "B", rater: "r1" },
      { promptId: "p1", armA: "arm0", armB: "arm1", winner: "B", rater: "r2" },
      { promptId: "p2", armA: "arm0", armB: "arm1", winner: "B", rater: "r1" },
      { promptId: "p2", armA: "arm0", armB: "arm1", winner: "B", rater: "r2" },
      { promptId: "p3", armA: "arm0", armB: "arm1", winner: "tie", rater: "r1" },
      { promptId: "p3", armA: "arm0", armB: "arm1", winner: "tie", rater: "r2" },
      { promptId: "p4", armA: "arm0", armB: "arm1", winner: "A", rater: "r1" },
      { promptId: "p4", armA: "arm0", armB: "arm1", winner: "A", rater: "r2" },
    ];
    const { ratings } = fitDavidsonBradleyTerry(votes, "arm0");
    expect(ratings.get("arm1")!).toBeGreaterThan(ratings.get("arm0")!);
    const summary = summarizeDbt(votes, "arm0", 100);
    expect(summary[0]!.arm).toBe("arm1");
    expect(summary[0]!.elo).toBeGreaterThan(1000);
    expect(krippendorffAlphaNominal(votes)).toBeCloseTo(1, 5);
  });

  test("computes fractional factorial main effects cleanly", () => {
    const effects = fractionalFactorialMainEffects([
      { factors: { hierarchy: false, color: false }, score: 0.4 },
      { factors: { hierarchy: true, color: false }, score: 0.7 },
      { factors: { hierarchy: false, color: true }, score: 0.5 },
      { factors: { hierarchy: true, color: true }, score: 0.8 },
    ]);
    expect(effects.hierarchy!.effect).toBeCloseTo(0.3, 5);
    expect(effects.color!.effect).toBeCloseTo(0.1, 5);
  });
});
