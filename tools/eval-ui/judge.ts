#!/usr/bin/env bun
// Blind pairwise A/B review gallery generator & Davidson–Bradley–Terry MLE scorer.
// Usage:
//   bun tools/eval-ui/judge.ts gallery arm0-baseline arm1-defaults [--out tools/eval-ui/runs/review.html]
//   bun tools/eval-ui/judge.ts score path/to/votes.json [--ref arm0-baseline]
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { krippendorffAlphaNominal, summarizeDbt, type PairwiseVote } from "./stats";

const RUNS_DIR = resolve(import.meta.dir, "runs");
const VIEWPORTS = ["wide-light", "wide-dark", "narrow-light", "narrow-dark"] as const;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string" },
    ref: { type: "string" },
    seed: { type: "string", default: "2026" },
    "no-inline": { type: "boolean", default: false },
  },
});

const [cmd, ...rest] = positionals;

function seededBool(key: string, seed: number): boolean {
  let h = seed >>> 0;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x5bd1e995);
  return ((h ^ (h >>> 15)) & 1) === 1;
}

function encodeDataUri(filePath: string, useWebp: boolean): string {
  if (useWebp) {
    const res = Bun.spawnSync(["cwebp", "-lossless", "-q", "75", "-quiet", filePath, "-o", "-"], {
      stdout: "pipe",
      stderr: "pipe",
    });
    if (res.exitCode === 0 && res.stdout.byteLength > 0) {
      return `data:image/webp;base64,${Buffer.from(res.stdout).toString("base64")}`;
    }
  }
  return `data:image/png;base64,${readFileSync(filePath).toString("base64")}`;
}

function buildGallery(arms: string[], outFile: string, seed: number, inlineImages: boolean): void {
  if (arms.length < 2) throw new Error("Provide at least 2 arm names to compare.");
  const summaries = arms.map((arm) => {
    const file = join(RUNS_DIR, arm, "summary.json");
    if (!existsSync(file)) throw new Error(`Missing summary: ${file}`);
    return JSON.parse(readFileSync(file, "utf8")) as { arm: string; results: any[] };
  });

  const outDir = dirname(resolve(outFile));
  const useWebp = inlineImages && Boolean(Bun.which("cwebp"));
  const imagePool: Record<string, string> = {};
  const pathToHash = new Map<string, string>();
  const refFor = (arm: string, key: string, vp: string): string => {
    const abs = join(RUNS_DIR, arm, key, `${vp}.png`);
    if (!inlineImages) return `${relative(outDir, join(RUNS_DIR, arm, key))}/${vp}.png`;
    if (!existsSync(abs)) return "";
    let hash = pathToHash.get(abs);
    if (!hash) {
      hash = createHash("sha256").update(readFileSync(abs)).digest("hex").slice(0, 12);
      pathToHash.set(abs, hash);
      if (!imagePool[hash]) imagePool[hash] = encodeDataUri(abs, useWebp);
    }
    return hash;
  };

  const pairs: {
    id: string;
    promptId: string;
    title: string;
    seed: number;
    leftArm: string;
    rightArm: string;
    left: Record<string, string>;
    right: Record<string, string>;
  }[] = [];

  for (let i = 0; i < summaries.length; i++) {
    for (let j = i + 1; j < summaries.length; j++) {
      const a = summaries[i]!;
      const b = summaries[j]!;
      const bMap = new Map(b.results.map((r) => [`${r.promptId}-s${r.seed}`, r]));
      for (const ra of a.results) {
        const key = `${ra.promptId}-s${ra.seed}`;
        const rb = bMap.get(key);
        if (!rb || !ra.compiled || !rb.compiled) continue;
        const swap = seededBool(`${key}:${a.arm}:${b.arm}`, seed);
        const [leftArm, rightArm] = swap ? [b.arm, a.arm] : [a.arm, b.arm];
        const left: Record<string, string> = {};
        const right: Record<string, string> = {};
        for (const vp of VIEWPORTS) {
          left[vp] = refFor(leftArm, key, vp);
          right[vp] = refFor(rightArm, key, vp);
        }
        pairs.push({
          id: `${key}__${leftArm}__vs__${rightArm}`,
          promptId: ra.promptId,
          title: ra.title,
          seed: ra.seed,
          leftArm,
          rightArm,
          left,
          right,
        });
      }
    }
  }

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Doomed Blind A/B UI Review (${pairs.length} pairs)</title>
<style>
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, sans-serif; background: #141413; color: #f2f2ee; }
  header { position: sticky; top: 0; z-index: 10; display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; padding: 10px 16px; background: #1c1c1a; border-bottom: 1px solid #30302c; }
  button { padding: 6px 11px; border-radius: 8px; border: 1px solid #3f3f3a; background: #2a2a27; color: #f2f2ee; cursor: pointer; font-weight: 600; font-size: 12px; white-space: nowrap; }
  button.primary { background: #3b6ef5; border-color: #3b6ef5; }
  button.active { background: #f2f2ee; color: #141413; }
  .stage { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; padding: 16px; }
  .pane { background: #1e1e1c; border: 1px solid #32322e; border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 8px; }
  .pane img { width: 100%; height: auto; border-radius: 8px; border: 1px solid #32322e; background: #000; display: block; }
  .meta { color: #b4b3ab; font-size: 13px; }
  .controls { margin-left: auto; display: flex; flex-wrap: wrap; gap: 6px; }
</style>
</head>
<body>
<header>
  <strong id="progress"></strong>
  <span id="promptTitle" class="meta"></span>
  <div class="controls">
    <button onclick="step(-1)">← Prev</button>
    <button onclick="step(1)">Next →</button>
    <button id="vpWideLight" class="active" onclick="setVp('wide-light')">Wide Light</button>
    <button id="vpWideDark" onclick="setVp('wide-dark')">Wide Dark</button>
    <button id="vpNarrowLight" onclick="setVp('narrow-light')">Narrow Light</button>
    <button id="vpNarrowDark" onclick="setVp('narrow-dark')">Narrow Dark</button>
    <button onclick="vote('A')">Left Better (A)</button>
    <button onclick="vote('tie')">Tie (T)</button>
    <button onclick="vote('B')">Right Better (B)</button>
    <button class="primary" onclick="exportVotes()">Export votes.json</button>
  </div>
</header>
<div class="stage">
  <div class="pane"><strong>Option Left</strong><img id="imgLeft" /></div>
  <div class="pane"><strong>Option Right</strong><img id="imgRight" /></div>
</div>
<script>
const INLINE = ${JSON.stringify(inlineImages)};
const IMAGES = ${JSON.stringify(imagePool)};
const PAIRS = ${JSON.stringify(pairs)};
let idx = 0, vp = 'wide-light';
const votes = {};
function srcOf(ref) { return INLINE ? (IMAGES[ref] || '') : ref; }
function step(d) { idx = Math.max(0, Math.min(PAIRS.length - 1, idx + d)); render(); }
function setVp(next) {
  vp = next;
  for (const [id, name] of [['vpWideLight','wide-light'],['vpWideDark','wide-dark'],['vpNarrowLight','narrow-light'],['vpNarrowDark','narrow-dark']]) {
    document.getElementById(id).classList.toggle('active', vp === name);
  }
  render();
}
function render() {
  if (!PAIRS.length) { document.getElementById('progress').textContent = 'No comparable pairs found.'; return; }
  const p = PAIRS[idx];
  document.getElementById('progress').textContent = \`Pair \${idx + 1} / \${PAIRS.length} (\${Object.keys(votes).length} voted)\`;
  document.getElementById('promptTitle').textContent = \`\${p.title} (\${p.promptId}, seed \${p.seed})\`;
  document.getElementById('imgLeft').src = srcOf(p.left[vp]);
  document.getElementById('imgRight').src = srcOf(p.right[vp]);
}
function vote(winner) {
  const p = PAIRS[idx];
  votes[p.id] = { promptId: p.promptId, seed: p.seed, armA: p.leftArm, armB: p.rightArm, winner, rater: 'human' };
  if (idx < PAIRS.length - 1) idx++;
  render();
}
function exportVotes() {
  const blob = new Blob([JSON.stringify(Object.values(votes), null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'votes.json';
  a.click();
}
addEventListener('keydown', (e) => {
  if (e.key === 'a' || e.key === 'A') vote('A');
  else if (e.key === 'b' || e.key === 'B') vote('B');
  else if (e.key === 't' || e.key === 'T') vote('tie');
  else if (e.key === 'ArrowRight') step(1);
  else if (e.key === 'ArrowLeft') step(-1);
});
render();
</script>
</body>
</html>`;

  writeFileSync(outFile, html, "utf8");
  const sizeKb = Math.round(Buffer.byteLength(html) / 1024);
  console.log(`Wrote blind A/B gallery with ${pairs.length} pairs (${Object.keys(imagePool).length} unique ${useWebp ? "lossless WebP" : "PNG"} images, ${sizeKb} KB) to ${outFile}`);
}

function scoreVotes(votesFile: string, refArm?: string): void {
  const votes = JSON.parse(readFileSync(votesFile, "utf8")) as PairwiseVote[];
  const ratings = summarizeDbt(votes, refArm);
  const alpha = krippendorffAlphaNominal(votes);
  console.log("Arm                      | Elo  | Lambda (95% CI)       | W-L-T      | WinRate");
  console.log("-------------------------+------+-----------------------+------------+--------");
  for (const r of ratings) {
    const ci = `${r.rating.toFixed(2)} [${r.ciLow.toFixed(2)}, ${r.ciHigh.toFixed(2)}]`;
    console.log(
      `${r.arm.padEnd(24)} | ${String(r.elo).padStart(4)} | ${ci.padEnd(21)} | ${`${r.wins}-${r.losses}-${r.ties}`.padEnd(10)} | ${(r.winRate * 100).toFixed(1)}%`,
    );
  }
  if (Number.isFinite(alpha)) console.log(`\nKrippendorff's alpha: ${alpha.toFixed(3)}`);
}

if (cmd === "gallery") {
  buildGallery(rest, values.out ?? join(RUNS_DIR, "review.html"), Number(values.seed ?? "2026"), !values["no-inline"]);
} else if (cmd === "score") {
  if (!rest[0]) throw new Error("Provide votes.json path.");
  scoreVotes(rest[0], values.ref);
} else {
  console.log("Usage:\n  bun tools/eval-ui/judge.ts gallery <armA> <armB> [...] [--out review.html]\n  bun tools/eval-ui/judge.ts score <votes.json> [--ref arm0]");
}
