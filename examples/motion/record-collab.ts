// Renders a 16:9 1080p60 product marketing video showcasing Human + Agent real-time collaboration inside a Doomed app:
//   Scene 1 (0:00–0:02.4): Kinetic hook — "Not a chatbot in a sidebar. A teammate inside your app." (two orbiting cursors)
//   Scene 2 (0:02.4–0:09.0): Human lassos a bouncy/chaotic section -> Agent scans with live Motion X-Ray & fixes it in place
//   Scene 3 (0:09.0–0:15.8): Polite co-driving — Human types live without focus theft, Agent curves AROUND Human's cursor (mutual SDF),
//                            and bends mid-flight to badge a card right where the Human drops it
//   Scene 4 (0:15.8–0:22.4): Two-handed co-design — Human sketches a rough path -> Agent refines it into a minimum-jerk curve,
//                            then Human & Agent simultaneously drag two cards into "Shipped" at 60 FPS!
//   Scene 5 (0:22.4–0:25.6): Hero end card — "Humans and agents. Moving together at 120 FPS."
//
// Usage: bun examples/motion/record-collab.ts [output.mp4]
import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { clamp, ease, lerp, lerpColor, spring } from "../../packages/doomed/src/ui/motion";
import { evalCubicBezier, minimumJerk, planPointerPath, retargetPointerPath } from "../../packages/doomed/src/ui/pointer";
import type { Area, Box, Line, Shape, TextLine } from "../../packages/doomed/src/window";
import { bitmapContext, drawArea, releaseContext } from "../../packages/doomed/src/window/macos-draw";
import { withAutoreleasePool } from "../../packages/doomed/src/window/objc";

const FPS = 60;
const SCALE = 1.5; // 1280 x 720 logical -> exact 1920 x 1080 Full HD Retina
const W = 1280;
const H = 720;
const OUT_PATH = resolve(process.argv[2] ?? resolve(import.meta.dir, "../../docs/media/human-agent-collab.mp4"));

const C = {
  bg: 0x09090b,
  panel: 0x111114,
  card: 0x18181d,
  cardHi: 0x202028,
  border: 0x272730,
  borderHi: 0x3b3b49,
  ink: 0xf4f4f6,
  muted: 0x8e8e9e,
  dim: 0x575766,
  human: 0xf59e0b,      // Warm amber for Human ("Zack")
  humanDeep: 0x3a2508,
  agent: 0x9b6bff,      // Luminous violet for Agent ("Agent")
  agentDeep: 0x241640,
  indigo: 0x6085ff,
  cyan: 0x38bdf8,
  emerald: 0x34d399,
  emeraldDeep: 0x103326,
  rose: 0xf87171,
  roseDeep: 0x3b1519,
  white: 0xffffff,
};

const box = (x: number, y: number, width: number, height: number, color: number, opts: Partial<Box> = {}): Box => ({
  x,
  y,
  width,
  height,
  color,
  ...opts,
});

const txt = (x: number, y: number, text: string, size: number, color: number, opts: Partial<TextLine> = {}): TextLine => ({
  x,
  y,
  text,
  size,
  bold: false,
  color,
  ...opts,
});

const dot = (cx: number, cy: number, r: number, color: number, border?: number, alpha = 1): Box => ({
  x: cx - r,
  y: cy - r,
  width: r * 2,
  height: r * 2,
  radius: r,
  color,
  alpha,
  ...(border !== undefined && { border, borderWidth: 1 }),
});

function polyline(pts: { x: number; y: number }[], stroke: number, color: number, alpha = 1, clip?: Area): Line | null {
  if (pts.length < 2) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const flat: number[] = [];
  for (const p of pts) flat.push(p.x - minX, p.y - minY);
  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
    points: flat,
    stroke,
    color,
    alpha,
    ...(clip && { clip }),
  };
}

function pill(x: number, y: number, w: number, h: number, label: string, fg: number, bg: number, border?: number, alpha = 1): Shape[] {
  return [
    box(x, y, w, h, bg, { radius: h / 2, border: border ?? fg, borderWidth: 1, alpha }),
    txt(x + 11, y + Math.round((h - 11) / 2) - 1, label, 11, fg, { bold: true, alpha }),
  ];
}

function cursorShapes(
  x: number,
  y: number,
  opts: { color: number; label: string; trail?: { x: number; y: number }[]; pressed?: boolean; alpha?: number; note?: string },
): Shape[] {
  const { color, label, trail, pressed, alpha = 1, note } = opts;
  const out: Shape[] = [];
  if (trail && trail.length >= 2) {
    const n = trail.length;
    for (let i = 1; i < n; i++) {
      const ratio = i / (n - 1);
      const seg = polyline([trail[i - 1]!, trail[i]!], 1.5 + ratio * 3, color, (0.05 + ratio * 0.44) * alpha);
      if (seg) out.push(seg);
    }
  }
  if (pressed) {
    out.push(dot(x, y, 16, color, color, 0.2 * alpha), dot(x, y, 9, color, C.white, 0.34 * alpha));
  }
  out.push({
    x,
    y,
    width: 18,
    height: 20,
    points: [0, 0, 0, 17, 5, 13, 10.5, 18.5, 13.5, 17, 8, 11.5, 14.5, 11, 0, 0],
    stroke: 1.5,
    color: C.white,
    fill: color,
    alpha,
  });
  const textLabel = note ? `${label} · ${note}` : label;
  const pw = Math.max(54, textLabel.length * 6.8 + 18);
  out.push(
    box(x + 14, y + 16, pw, 22, color, { radius: 11, alpha }),
    txt(x + 22, y + 20, textLabel, 11, C.bg, { bold: true, alpha }),
  );
  return out;
}

function windowFrame(x: number, y: number, w: number, h: number, title: string, rightPill?: { label: string; color: number }): Shape[] {
  const out: Shape[] = [
    box(x, y, w, h, C.panel, { radius: 14, border: C.border, borderWidth: 1 }),
    box(x + 1, y + 1, w - 2, 36, 0x141418, { radius: 13 }),
    box(x + 1, y + 26, w - 2, 11, 0x141418),
    box(x + 1, y + 37, w - 2, 1, C.border),
    dot(x + 18, y + 19, 5.5, 0xff5f57),
    dot(x + 36, y + 19, 5.5, 0xfebc2e),
    dot(x + 54, y + 19, 5.5, 0x28c840),
    txt(x + Math.round(w / 2) - Math.round(title.length * 3.4), y + 12, title, 12, C.muted, { bold: true }),
  ];
  if (rightPill) {
    const pw = rightPill.label.length * 6.6 + 22;
    out.push(...pill(x + w - pw - 14, y + 7, pw, 22, rightPill.label, rightPill.color, C.card, C.borderHi));
  }
  return out;
}

function presenceHeader(appX: number, appY: number, appW: number, title: string, subtitle: string): Shape[] {
  return [
    txt(appX + 28, appY + 52, title, 21, C.ink, { bold: true }),
    txt(appX + 28, appY + 79, subtitle, 12, C.muted),
    // Live multiplayer presence avatars (Human + Agent active in same window!)
    dot(appX + appW - 196, appY + 64, 5, C.human),
    txt(appX + appW - 185, appY + 57, "Zack", 12, C.human, { bold: true }),
    dot(appX + appW - 134, appY + 64, 5, C.agent),
    txt(appX + appW - 123, appY + 57, "Agent", 12, C.agent, { bold: true }),
    ...pill(appX + appW - 72, appY + 53, 46, 22, "LIVE", C.emerald, C.emeraldDeep),
  ];
}

function editorialSidebar(activeStep: 1 | 2 | 3): Shape[] {
  const steps = [
    {
      num: "01",
      title: "Point, don't prompt",
      l1: "Circle what feels off on screen.",
      l2: "Agent X-Rays and fixes it live.",
    },
    {
      num: "02",
      title: "Polite co-driving",
      l1: "Keep typing while Agent works.",
      l2: "Cursors step around each other.",
    },
    {
      num: "03",
      title: "Two-handed co-design",
      l1: "Sketch rough intent; Agent refines.",
      l2: "Drag & organize the board together.",
    },
  ];
  const out: Shape[] = [
    txt(56, 78, "Human & agent.", 36, C.ink, { bold: true }),
    txt(56, 122, "Same window.", 36, C.agent, { bold: true }),
    txt(56, 178, "Real-time spatial collaboration at 120 FPS.", 14, C.muted),
    // Live cursor legend
    dot(64, 218, 5, C.human),
    txt(76, 211, "Zack (Human)", 12, C.human, { bold: true }),
    dot(186, 218, 5, C.agent),
    txt(198, 211, "Doomed Agent", 12, C.agent, { bold: true }),
  ];
  for (let i = 0; i < 3; i++) {
    const st = steps[i]!;
    const idx = i + 1;
    const isActive = idx === activeStep;
    const isDone = idx < activeStep;
    const y = 254 + i * 106;
    out.push(
      box(56, y, 374, 90, isActive ? 0x161224 : C.panel, {
        radius: 12,
        border: isActive ? C.agent : C.border,
        borderWidth: isActive ? 1.5 : 1,
      }),
      txt(76, y + 16, `${isDone ? "✓  " : ""}${st.num} · ${st.title}`, 15, isActive ? C.ink : isDone ? C.emerald : C.dim, { bold: true }),
      txt(76, y + 43, st.l1, 12, isActive ? C.muted : C.dim),
      txt(76, y + 61, st.l2, 12, isActive ? C.muted : C.dim),
    );
  }
  return out;
}

function fadeOverlay(alpha: number): Shape[] {
  return alpha > 0.01 ? [box(0, 0, W, H, C.bg, { alpha: clamp(alpha, 0, 1) })] : [];
}

async function main() {
  await mkdir(dirname(OUT_PATH), { recursive: true });
  const pxW = Math.round(W * SCALE);
  const pxH = Math.round(H * SCALE);
  const pixels = new Uint8Array(pxW * pxH * 4);
  const ctx = bitmapContext(pixels, pxW, pxH, pxW * 4, SCALE);

  const ffmpeg = Bun.spawn(
    [
      "ffmpeg",
      "-y",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "bgr0",
      "-s",
      `${pxW}x${pxH}`,
      "-r",
      String(FPS),
      "-i",
      "-",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-crf",
      "16",
      "-preset",
      "fast",
      "-movflags",
      "+faststart",
      OUT_PATH,
    ],
    { stdin: "pipe", stdout: "ignore", stderr: "pipe" },
  );

  let frameCount = 0;
  const emit = async (shapes: Shape[], repeat = 1) => {
    withAutoreleasePool(() => {
      drawArea(ctx, shapes, { x: 0, y: 0, width: W, height: H }, C.bg, SCALE);
    });
    for (let r = 0; r < repeat; r++) {
      ffmpeg.stdin.write(pixels);
      await ffmpeg.stdin.flush();
      frameCount++;
    }
  };

  // =========================================================================
  // SCENE 1 (0:00 – 0:02.5 · 150 frames): TWO CURSORS MEET — TEAMMATE HOOK
  // =========================================================================
  {
    const total = 150;
    const humanTrail: { x: number; y: number }[] = [];
    const agentTrail: { x: number; y: number }[] = [];
    for (let f = 0; f < total; f++) {
      const tMs = (f / FPS) * 1000;
      const shapes: Shape[] = [];
      shapes.push(box(220, 175, 840, 360, 0x120f1c, { radius: 44, alpha: 0.6 }));

      const hY = spring(300, 236, tMs, 380, 28);
      const hA = ease(clamp(tMs / 280, 0, 1), "out");
      const sMs = Math.max(0, tMs - 420);
      const sY = spring(348, 304, sMs, 360, 26);
      const sA = ease(clamp(sMs / 300, 0, 1), "out");

      shapes.push(
        txt(336, hY, "Not a chatbot in a sidebar.", 44, C.ink, { bold: true, alpha: hA }),
        txt(390, sY, "A teammate inside your app.", 34, C.agent, { bold: true, alpha: sA }),
      );

      // Two live cursors sweep gracefully in from opposite corners to meet underneath!
      const moveTau = clamp((tMs - 550) / 1150, 0, 1);
      if (tMs >= 550) {
        const s = minimumJerk(moveTau);
        const hx = lerp(240, 560, s);
        const hy = lerp(490, 424, s) - Math.sin(s * Math.PI) * 52;
        const ax = lerp(1040, 710, s);
        const ay = lerp(490, 424, s) + Math.sin(s * Math.PI) * 44;
        if (moveTau < 0.99) {
          humanTrail.push({ x: hx, y: hy });
          agentTrail.push({ x: ax, y: ay });
          if (humanTrail.length > 16) humanTrail.shift();
          if (agentTrail.length > 16) agentTrail.shift();
        }
        const cA = clamp((tMs - 550) / 220, 0, 1);
        shapes.push(
          ...cursorShapes(hx, hy, { color: C.human, label: "Zack", trail: humanTrail, alpha: cA }),
          ...cursorShapes(ax, ay, { color: C.agent, label: "Agent", trail: agentTrail, alpha: cA }),
        );
      }

      const fadeOut = f > total - 16 ? ease((f - (total - 16)) / 16, "in") : 0;
      shapes.push(...fadeOverlay(fadeOut));
      await emit(shapes);
    }
  }

  // =========================================================================
  // SCENE 2 (0:02.5 – 0:09.1 · 396 frames): HUMAN LASSOS SLOP -> AGENT X-RAYS & FIXES IT LIVE
  // =========================================================================
  {
    const total = 396;
    const appX = 480;
    const appY = 48;
    const appW = 744;
    const appH = 624;
    const hTrail: { x: number; y: number }[] = [];
    const aTrail: { x: number; y: number }[] = [];

    const cards = [
      { name: "Payment Webhook", tag: "API", col: C.cyan },
      { name: "Checkout Sheet", tag: "UI", col: C.agent },
      { name: "Receipt Email", tag: "Mail", col: C.emerald },
    ];

    // Timeline (6600ms):
    // 0..1100ms: Sloppy jelly toast bounces wildly while Zack's cursor approaches
    // 1100..2350ms: Zack drags an amber lasso circle around the bouncy toast & drops note "too bouncy — calm this"
    // 2350..3750ms: Agent glides over (politely staying to the right of Zack!), activates live Motion X-Ray on the lassoed zone -> detects 73% overshoot!
    // 3750..5000ms: Agent switches preset live (`jelly -> balanced`), replays smooth tactile slide (4% overshoot, 0 crossings)!
    // 5000..6600ms: Zack glides to "✓ Keep" pill & clicks it!
    const lassoPts: { x: number; y: number }[] = [];
    const lassoCx = appX + 372;
    const lassoCy = appY + 470;
    const lassoRx = 315;
    const lassoRy = 58;
    const keepBox: Area = { x: appX + 576, y: appY + 558, width: 132, height: 36 };

    for (let f = 0; f < total; f++) {
      const tMs = (f / FPS) * 1000;
      const shapes: Shape[] = [];
      const fadeIn = f < 14 ? 1 - ease(f / 14, "out") : 0;

      shapes.push(
        ...editorialSidebar(1),
        ...windowFrame(appX, appY, appW, appH, "Pulse — Live Motion Review"),
        ...presenceHeader(appX, appY, appW, "Checkout Flow", "Edit motion together in the running window"),
      );

      // Top 3 static feature cards
      for (let i = 0; i < 3; i++) {
        const c = cards[i]!;
        const cx = appX + 28 + i * 234;
        const cy = appY + 124;
        shapes.push(
          box(cx, cy, 220, 94, C.card, { radius: 10, border: C.border, borderWidth: 1 }),
          txt(cx + 16, cy + 18, c.name, 14, C.ink, { bold: true }),
          ...pill(cx + 16, cy + 54, 58, 22, c.tag, c.col, C.panel),
        );
      }

      // Preview stage containing the animated notification banner!
      const stageX = appX + 28;
      const stageY = appY + 244;
      const stageW = appW - 56;
      const stageH = 294;
      const stageClip: Area = { x: stageX + 2, y: stageY + 2, width: stageW - 4, height: stageH - 4 };
      shapes.push(
        box(stageX, stageY, stageW, stageH, 0x0e0e12, { radius: 12, border: C.border, borderWidth: 1 }),
        txt(stageX + 18, stageY + 14, "LIVE COMPONENT PREVIEW", 10, C.dim, { bold: true, mono: true }),
      );

      const fixedMode = tMs >= 3850;
      const toastClip = stageClip;

      // Before fix: loops wild jelly bounce; after fix at 3850ms: glides smoothly with Balanced spring!
      let toastY: number;
      if (!fixedMode) {
        const jellyElapsed = Math.max(0, tMs - 150);
        toastY = spring(stageY + stageH - 10, stageY + 188, jellyElapsed, 420, 4.2);
      } else {
        const fixElapsed = tMs - 3850;
        toastY = spring(stageY + stageH - 10, stageY + 188, fixElapsed, 400, 28);
      }
      const presetChipCol = fixedMode ? C.emerald : C.rose;
      const presetChipBg = fixedMode ? C.emeraldDeep : C.roseDeep;
      shapes.push(
        ...pill(stageX + stageW - 216, stageY + 10, 200, 24, fixedMode ? "preset: balanced (4% bounce)" : "preset: raw jelly (73% bounce)", presetChipCol, presetChipBg),
        // The actual Toast card inside preview
        box(stageX + 44, toastY, stageW - 88, 72, fixedMode ? C.emeraldDeep : C.roseDeep, {
          radius: 12,
          border: fixedMode ? C.emerald : C.rose,
          borderWidth: 1.5,
          clip: toastClip,
        }),
        dot(stageX + 68, toastY + 36, 7, fixedMode ? C.emerald : C.rose, undefined, 1),
        txt(stageX + 86, toastY + 18, "Payment Confirmed — $240.00", 15, C.ink, { bold: true, clip: toastClip }),
        txt(stageX + 86, toastY + 42, fixedMode ? "Silky balanced settle · 320ms · zero ringing" : "Rubbery spring overshoot ringing past target", 12, fixedMode ? C.emerald : C.rose, { clip: toastClip }),
      );

      // Human draws amber lasso around the bouncing toast (1100..2200ms)
      if (tMs >= 1100 && tMs < 4200) {
        const drawFrac = ease(clamp((tMs - 1100) / 1000, 0, 1), "inOut");
        const ptsNow = Math.max(2, Math.round(drawFrac * 44));
        lassoPts.length = 0;
        for (let i = 0; i <= ptsNow; i++) {
          const ang = -Math.PI * 0.85 + (i / 44) * Math.PI * 2.04;
          const wob = Math.sin(i * 0.9) * 3.5;
          lassoPts.push({
            x: lassoCx + Math.cos(ang) * (lassoRx + wob),
            y: lassoCy + Math.sin(ang) * (lassoRy + wob * 0.5),
          });
        }
        const lassoAlpha = tMs > 3650 ? 1 - clamp((tMs - 3650) / 450, 0, 1) : 0.9;
        const lassoLine = polyline(lassoPts, 2.6, C.human, lassoAlpha);
        if (lassoLine) shapes.push(lassoLine);
      }

      // Human comment bubble appears once lasso finishes
      if (tMs >= 2100 && tMs < 5100) {
        const bubbleA = tMs > 4600 ? 1 - clamp((tMs - 4600) / 400, 0, 1) : ease(clamp((tMs - 2100) / 220, 0, 1), "out");
        shapes.push(
          box(stageX + 44, stageY + 72, 276, 44, C.humanDeep, { radius: 10, border: C.human, borderWidth: 1.5, alpha: bubbleA }),
          txt(stageX + 60, stageY + 87, "Zack: \"too bouncy — calm this down\"", 12, C.human, { bold: true, alpha: bubbleA }),
        );
      }

      // Agent live Motion X-Ray overlay (2650..3850ms) — shows overshoot curve & spacing dots right inside preview!
      if (tMs >= 2650 && tMs < 4600) {
        const xA = tMs > 4200 ? 1 - clamp((tMs - 4200) / 350, 0, 1) : ease(clamp((tMs - 2650) / 260, 0, 1), "out");
        // Spacing dots along vertical travel showing jelly overshoot (before fix) or crisp path (after fix)
        const dotX = stageX + stageW - 76;
        for (let st = 0; st <= 720; st += 28) {
          const dy = fixedMode
            ? spring(stageY + stageH - 10, stageY + 188, st, 400, 28) + 36
            : spring(stageY + stageH - 10, stageY + 188, st, 420, 4.2) + 36;
          if (dy > stageY + 40 && dy < stageY + stageH - 6) {
            shapes.push(dot(dotX, dy, 3.5, fixedMode ? C.emerald : dy < stageY + 216 ? C.rose : C.agent, C.white, xA));
          }
        }
        // Agent reply pill next to Zack's bubble
        const msg = fixedMode ? "Agent: \"Switched to balanced · 4% settle ✓\"" : "Agent X-Ray: \"73% bounce — fixing...\"";
        const msgCol = fixedMode ? C.emerald : C.agent;
        const msgBg = fixedMode ? C.emeraldDeep : C.agentDeep;
        shapes.push(
          box(stageX + 334, stageY + 72, 336, 44, msgBg, { radius: 10, border: msgCol, borderWidth: 1.5, alpha: xA }),
          txt(stageX + 348, stageY + 87, msg, 12, msgCol, { bold: true, alpha: xA }),
        );
      }

      // Bottom bar with "✓ Keep Change" pill that Zack clicks at t=5650ms!
      const kept = tMs >= 5650;
      if (fixedMode) {
        const barA = ease(clamp((tMs - 4200) / 260, 0, 1), "out");
        shapes.push(
          txt(appX + 28, appY + 568, kept ? "✓ Live motion token updated in doomed.config.ts" : "Agent applied calibrated balanced spring live:", 13, kept ? C.emerald : C.muted, { bold: kept, alpha: barA }),
          box(keepBox.x, keepBox.y, keepBox.width, keepBox.height, kept ? C.emerald : C.human, { radius: 8, alpha: barA }),
          txt(keepBox.x + (kept ? 32 : 24), keepBox.y + 10, kept ? "✓ Kept!" : "Keep Feel", 13, C.bg, { bold: true, alpha: barA }),
        );
      }

      // --- HUMAN CURSOR ("Zack") ---
      let hx = appX + 180;
      let hy = appY + 340;
      let hPressed = false;
      if (tMs < 1100) {
        const s = minimumJerk(clamp(tMs / 950, 0, 1));
        hx = lerp(appX + 140, lassoCx + Math.cos(-Math.PI * 0.85) * lassoRx, s);
        hy = lerp(appY + 260, lassoCy + Math.sin(-Math.PI * 0.85) * lassoRy, s);
      } else if (tMs < 2100) {
        hPressed = true;
        const last = lassoPts.at(-1)!;
        hx = last.x;
        hy = last.y;
      } else if (tMs < 4900) {
        // Parks politely to the left while watching Agent inspect & fix
        const s = minimumJerk(clamp((tMs - 2100) / 550, 0, 1));
        const from = lassoPts.at(-1) ?? { x: lassoCx - 200, y: lassoCy };
        hx = lerp(from.x, appX + 140, s);
        hy = lerp(from.y, appY + 380, s);
      } else {
        // Glides smoothly down to click "Keep Feel"!
        const s = minimumJerk(clamp((tMs - 4900) / 700, 0, 1));
        hx = lerp(appX + 140, keepBox.x + keepBox.width / 2, s);
        hy = lerp(appY + 380, keepBox.y + keepBox.height / 2, s) + Math.sin(s * Math.PI) * 28;
        hPressed = tMs >= 5600 && tMs <= 5780;
      }
      if (tMs < 5750) {
        hTrail.push({ x: hx, y: hy });
        if (hTrail.length > 12) hTrail.shift();
      } else {
        hTrail.length = 0;
      }

      // --- AGENT CURSOR ("Agent") ---
      let ax = appX + 640;
      let ay = appY + 160;
      let aPressed = false;
      if (tMs < 2350) {
        // Waits patiently near top-right until Zack finishes gesturing
        ax = appX + 635 + Math.sin(tMs * 0.002) * 4;
        ay = appY + 150;
      } else if (tMs < 3500) {
        const s = minimumJerk(clamp((tMs - 2350) / 800, 0, 1));
        ax = lerp(appX + 635, stageX + stageW - 120, s);
        ay = lerp(appY + 150, stageY + 225, s) - Math.sin(s * Math.PI) * 26;
      } else if (tMs < 4300) {
        // Glides up to the preset pill and flips it from jelly -> balanced!
        const s = minimumJerk(clamp((tMs - 3500) / 420, 0, 1));
        ax = lerp(stageX + stageW - 120, stageX + stageW - 110, s);
        ay = lerp(stageY + 225, stageY + 22, s);
        aPressed = tMs >= 3820 && tMs <= 3980;
      } else {
        // Steps gracefully back out of Zack's way as Zack clicks Keep!
        const s = minimumJerk(clamp((tMs - 4300) / 700, 0, 1));
        ax = lerp(stageX + stageW - 110, appX + 640, s);
        ay = lerp(stageY + 22, appY + 290, s);
      }
      if (tMs >= 2350 && tMs < 5100) {
        aTrail.push({ x: ax, y: ay });
        if (aTrail.length > 12) aTrail.shift();
      } else {
        aTrail.length = 0;
      }

      shapes.push(
        ...cursorShapes(ax, ay, { color: C.agent, label: "Agent", trail: aTrail, pressed: aPressed }),
        ...cursorShapes(hx, hy, { color: C.human, label: "Zack", trail: hTrail, pressed: hPressed }),
      );

      const fadeOut = f > total - 14 ? ease((f - (total - 14)) / 14, "in") : 0;
      shapes.push(...fadeOverlay(Math.max(fadeIn, fadeOut)));
      await emit(shapes);
    }
  }

  // =========================================================================
  // SCENE 3 (0:09.1 – 0:16.1 · 420 frames): POLITE CO-DRIVING (HUMAN TYPES + DRAGS WHILE AGENT AVOIDS HUMAN CURSOR & INTERCEPTS!)
  // =========================================================================
  {
    const total = 420;
    const appX = 480;
    const appY = 48;
    const appW = 744;
    const appH = 624;

    const inputBox: Area = { x: appX + 28, y: appY + 114, width: appW - 56, height: 48 };
    const fullNote = "v4.2: Native 120 FPS motion vision + polite co-driving";

    const row1Y = appY + 216;
    const row2Y = appY + 314;
    const row3Y = appY + 412;

    const hTrail: { x: number; y: number }[] = [];
    const aTrail: { x: number; y: number }[] = [];

    // Agent path 1 (600..2100ms): sweeps across window to check off "Sign macOS DMG" while curving AROUND Zack's live cursor!
    // Human drag (2700..4400ms): Zack drags "Metal 120Hz" from row1 DOWN to row3 (swapping with row2/row3)!
    // Agent path 2 (2850..5000ms): Agent was ALREADY heading to badge "Metal 120Hz" at row1 — bends smoothly mid-air as Zack drags it down, waits for Zack to drop it, and clicks "Verify" at row3!
    const dmgCheckPt = { x: appX + 638, y: row2Y + 42 };
    let agentIntercept = planPointerPath(
      dmgCheckPt,
      { x: appX + 638, y: row1Y + 42 },
      [],
      { width: W, height: H },
      90,
      1.6,
    );

    for (let f = 0; f < total; f++) {
      const tMs = (f / FPS) * 1000;
      const shapes: Shape[] = [];
      const fadeIn = f < 14 ? 1 - ease(f / 14, "out") : 0;

      shapes.push(
        ...editorialSidebar(2),
        ...windowFrame(appX, appY, appW, appH, "Pulse — Release Checklist"),
        ...presenceHeader(appX, appY, appW, "Release v4.2 Notes", "Human keeps focus while Agent works in parallel"),
      );

      // --- 1. Live human typing input (Zack types continuously 0..2400ms, never interrupted!) ---
      const typedChars = Math.min(fullNote.length, Math.floor((tMs / 2300) * fullNote.length));
      const typedText = fullNote.slice(0, typedChars);
      const typingFocused = tMs < 2550;
      const blink = Math.floor(tMs / 420) % 2 === 0;
      shapes.push(
        box(inputBox.x, inputBox.y, inputBox.width, inputBox.height, C.card, {
          radius: 10,
          border: typingFocused ? C.human : C.border,
          borderWidth: typingFocused ? 1.8 : 1,
        }),
        txt(inputBox.x + 16, inputBox.y + 15, typedText, 14, C.ink, { bold: false }),
      );
      if (typingFocused && blink) {
        const caretX = inputBox.x + 16 + typedText.length * 7.6;
        shapes.push(box(caretX, inputBox.y + 12, 2, 24, C.human));
      }
      if (typingFocused) {
        shapes.push(...pill(inputBox.x + inputBox.width - 152, inputBox.y + 12, 138, 24, "Zack typing...", C.human, C.humanDeep));
      }

      // Section label
      shapes.push(txt(appX + 28, appY + 186, "PRE-FLIGHT CHECKLIST", 11, C.dim, { bold: true, mono: true }));

      // --- 2. Interactive checklist cards (Human drags Card 1 from row1 -> row3 at 2700..4400ms!) ---
      const dmgChecked = tMs >= 2100;
      const dmgCheckMs = Math.max(0, tMs - 2100);
      const dragStartMs = 2700;
      const dragDurMs = 1550;
      const hDragging = tMs >= dragStartMs && tMs < dragStartMs + dragDurMs;
      const hDragTau = clamp((tMs - dragStartMs) / dragDurMs, 0, 1);
      const hDropped = tMs >= dragStartMs + dragDurMs;

      const metalY = hDropped
        ? spring(row3Y - 6, row3Y, tMs - (dragStartMs + dragDurMs), 420, 28)
        : hDragging
          ? lerp(row1Y, row3Y, minimumJerk(hDragTau))
          : row1Y;
      const metalX = hDragging ? appX + 28 - Math.sin(minimumJerk(hDragTau) * Math.PI) * 18 : appX + 28;

      // Other two rows slide smoothly up as Zack drags Metal 120Hz past them!
      const dmgShiftUp = tMs >= 3200 ? spring(0, -(row2Y - row1Y), tMs - 3200, 380, 30) : 0;
      const edgeShiftUp = tMs >= 3650 ? spring(0, -(row3Y - row2Y), tMs - 3650, 380, 30) : 0;

      const metalVerified = tMs >= 5300;
      const metalVerifyMs = Math.max(0, tMs - 5300);

      // Draw stationary/sliding cards first (Row 2 & Row 3)
      const drawRow = (
        x: number,
        y: number,
        title: string,
        sub: string,
        badge: string,
        badgeCol: number,
        borderCol: number,
        elevated = false,
      ) => {
        if (elevated) shapes.push(box(x + 4, y + 10, appW - 56, 82, 0x000000, { radius: 12, alpha: 0.45 }));
        shapes.push(
          box(x, y, appW - 56, 82, elevated ? 0x221b14 : C.card, {
            radius: 12,
            border: borderCol,
            borderWidth: elevated || borderCol !== C.border ? 1.8 : 1,
          }),
          txt(x + 20, y + 16, title, 15, C.ink, { bold: true }),
          txt(x + 20, y + 43, sub, 12, C.muted),
          ...pill(x + appW - 196, y + 26, 124, 30, badge, badgeCol, C.panel, badgeCol),
        );
      };

      const dmgCol = lerpColor(C.muted, C.emerald, clamp(dmgCheckMs / 240, 0, 1));
      drawRow(
        appX + 28,
        row2Y + dmgShiftUp,
        "Sign macOS DMG",
        "Notarized Ed25519 binary delta",
        dmgChecked ? "✓ Signed" : "Pending",
        dmgCol,
        dmgChecked ? C.emerald : C.border,
      );
      drawRow(
        appX + 28,
        row3Y + edgeShiftUp,
        "Warm Edge Cache",
        "Global KV & CDN assets",
        "Ready",
        C.cyan,
        C.border,
      );

      // Draw Hero "Metal 120Hz" card on top when dragged by Zack!
      const metalBadgeCol = lerpColor(C.indigo, C.emerald, clamp(metalVerifyMs / 260, 0, 1));
      drawRow(
        metalX,
        metalY,
        "Metal 120Hz Compositor",
        hDragging ? "Zack dragging to bottom of queue..." : metalVerified ? "Verified by Agent right where Zack dropped it" : "Zero-copy shared memory batches",
        metalVerified ? "✓ Verified" : "Needs Check",
        metalBadgeCol,
        hDragging ? C.human : metalVerified ? C.emerald : C.borderHi,
        hDragging,
      );

      // --- HUMAN CURSOR ("Zack") ---
      let hx: number;
      let hy: number;
      if (tMs < 1900) {
        // Resting casually in the middle-right near the input while typing
        hx = appX + 390 + Math.sin(tMs * 0.003) * 18;
        hy = appY + 250 + Math.cos(tMs * 0.0025) * 10;
      } else if (tMs < dragStartMs) {
        // Glides smoothly to grab "Metal 120Hz" at row 1
        const s = minimumJerk(clamp((tMs - 1900) / 700, 0, 1));
        hx = lerp(appX + 390, appX + 210, s);
        hy = lerp(appY + 250, row1Y + 42, s);
      } else if (hDragging) {
        hx = metalX + 182;
        hy = metalY + 42;
      } else {
        // Releases and steps smoothly left so Agent has clear room!
        const s = minimumJerk(clamp((tMs - (dragStartMs + dragDurMs)) / 650, 0, 1));
        hx = lerp(appX + 210, appX + 130, s);
        hy = lerp(row3Y + 42, row3Y + 122, s);
      }
      if (tMs > 1900 && tMs < 5000) {
        hTrail.push({ x: hx, y: hy });
        if (hTrail.length > 10) hTrail.shift();
      } else {
        hTrail.length = 0;
      }

      // --- AGENT CURSOR ("Agent") ---
      // Phase 1 (400..2100ms): Moves from left-bottom to "Sign macOS DMG" while politely curving AROUND Zack's cursor!
      let ax: number;
      let ay: number;
      let aPressed = false;
      if (tMs < 2450) {
        const humanBubble: Area = { x: hx - 54, y: hy - 34, width: 140, height: 84 };
        const politePath = planPointerPath(
          { x: appX + 120, y: appY + 540 },
          dmgCheckPt,
          [humanBubble],
          { width: W, height: H },
          110,
          1.5,
        );
        const tau = clamp((tMs - 400) / 1600, 0, 1);
        const cur = evalCubicBezier(politePath.start, politePath.cp1, politePath.cp2, politePath.end, minimumJerk(tau));
        ax = cur.x;
        ay = cur.y;
        aPressed = tMs >= 2050 && tMs <= 2200;

        // Subtle mutual-courtesy halo around Zack's cursor while Agent steers around him!
        if (tau > 0.1 && tau < 0.92) {
          shapes.push(
            dot(hx + 16, hy + 8, 54, C.human, C.human, 0.08),
            ...pill(hx - 24, hy - 48, 166, 22, "Agent yielding space", C.agent, C.agentDeep),
          );
        }
        if (tau > 0.02 && tau < 0.98) {
          aTrail.push(cur);
          if (aTrail.length > 14) aTrail.shift();
        } else {
          aTrail.length = 0;
        }
      } else {
        // Phase 2 (2850..5300ms): Agent heads to badge "Metal 120Hz", bends mid-flight as Zack drags it down to row3!
        const liveTarget = { x: metalX + appW - 134, y: metalY + 41 };
        agentIntercept = retargetPointerPath(agentIntercept, liveTarget);
        const tau = clamp((tMs - 2850) / 2350, 0, 1);
        const cur = evalCubicBezier(agentIntercept.start, agentIntercept.cp1, agentIntercept.cp2, agentIntercept.end, minimumJerk(tau));
        ax = cur.x;
        ay = cur.y;
        aPressed = tMs >= 5240 && tMs <= 5400;

        if (tau > 0.05 && tau < 0.96) {
          const arcPts: { x: number; y: number }[] = [];
          for (let k = 0; k <= 24; k++) arcPts.push(evalCubicBezier(agentIntercept.start, agentIntercept.cp1, agentIntercept.cp2, agentIntercept.end, k / 24));
          const al = polyline(arcPts, 1.8, C.agent, 0.35);
          if (al) shapes.push(al);
          aTrail.push(cur);
          if (aTrail.length > 14) aTrail.shift();
        } else {
          aTrail.length = 0;
        }
      }

      shapes.push(
        ...cursorShapes(ax, ay, { color: C.agent, label: "Agent", trail: aTrail, pressed: aPressed }),
        ...cursorShapes(hx, hy, { color: C.human, label: "Zack", trail: hTrail, pressed: hDragging }),
      );

      const fadeOut = f > total - 14 ? ease((f - (total - 14)) / 14, "in") : 0;
      shapes.push(...fadeOverlay(Math.max(fadeIn, fadeOut)));
      await emit(shapes);
    }
  }

  // =========================================================================
  // SCENE 4 (0:16.1 – 0:22.9 · 408 frames): TWO-HANDED CO-DESIGN & PARALLEL KANBAN DRAG!
  // =========================================================================
  {
    const total = 408;
    const appX = 480;
    const appY = 48;
    const appW = 744;
    const appH = 624;

    // Top half of window: Interactive Motion Path Sketchpad (Zack sketches rough curve -> Agent refines to smooth spacing-dot curve!)
    const padX = appX + 28;
    const padY = appY + 108;
    const padW = appW - 56;
    const padH = 152;
    const pStart = { x: padX + 58, y: padY + 108 };
    const pEnd = { x: padX + padW - 58, y: padY + 52 };

    // Bottom half of window: 2-Column Live Board where Zack & Agent SIMULTANEOUSLY drag two cards into "Shipped"!
    const colTop = appY + 284;
    const colH = 314;
    const leftColX = appX + 28;
    const rightColX = appX + 382;
    const colW = 334;
    const cardW = 306;
    const cardH = 74;

    const hCardStart = { x: leftColX + 14, y: colTop + 44 };
    const hCardEnd = { x: rightColX + 14, y: colTop + 44 };
    const aCardStart = { x: leftColX + 14, y: colTop + 132 };
    const aCardEnd = { x: rightColX + 14, y: colTop + 132 };

    const hTrail: { x: number; y: number }[] = [];
    const aTrail: { x: number; y: number }[] = [];

    for (let f = 0; f < total; f++) {
      const tMs = (f / FPS) * 1000;
      const shapes: Shape[] = [];
      const fadeIn = f < 14 ? 1 - ease(f / 14, "out") : 0;

      shapes.push(
        ...editorialSidebar(3),
        ...windowFrame(appX, appY, appW, appH, "Pulse — Co-Design Studio"),
        ...presenceHeader(appX, appY, appW, "Sketch & Ship Together", "Human draws rough intent · Agent refines & ships alongside"),
      );

      // --- TOP: Sketchpad (0..1800ms Zack sketches rough hand-drawn arc; 1800..3100ms Agent refines it to smooth Bézier + spacing dots!) ---
      const sketchTau = clamp((tMs - 200) / 1400, 0, 1);
      const refineTau = clamp((tMs - 1850) / 1000, 0, 1);
      shapes.push(
        box(padX, padY, padW, padH, 0x0d0d11, { radius: 12, border: C.border, borderWidth: 1 }),
        txt(padX + 16, padY + 12, "SHARED MOTION CANVAS", 10, C.dim, { bold: true, mono: true }),
        dot(pStart.x, pStart.y, 6, C.human),
        dot(pEnd.x, pEnd.y, 6, C.emerald),
      );

      // Zack's hand-drawn rough sketch (slightly bumpy human polyline)
      const roughPts: { x: number; y: number }[] = [];
      const roughCount = Math.max(2, Math.round(sketchTau * 40));
      for (let i = 0; i <= roughCount; i++) {
        const u = i / 40;
        const wobY = Math.sin(u * 22) * 5 + Math.cos(u * 13) * 3.5;
        const x = lerp(pStart.x, pEnd.x, u);
        const y = lerp(pStart.y, pEnd.y, u) - Math.sin(u * Math.PI) * 46 + wobY;
        roughPts.push({ x, y });
      }
      if (tMs >= 200) {
        const roughAlpha = refineTau > 0 ? lerp(0.85, 0.25, refineTau) : 0.85;
        const rl = polyline(roughPts, 2.5, C.human, roughAlpha);
        if (rl) shapes.push(rl);
      }

      // Agent's refined smooth minimum-jerk Bézier + 24ms spacing dots!
      const cp1 = { x: pStart.x + 170, y: pStart.y - 82 };
      const cp2 = { x: pEnd.x - 160, y: pEnd.y - 36 };
      if (refineTau > 0.01) {
        const smoothPts: { x: number; y: number }[] = [];
        const sc = Math.max(2, Math.round(refineTau * 42));
        for (let i = 0; i <= sc; i++) smoothPts.push(evalCubicBezier(pStart, cp1, cp2, pEnd, i / 42));
        const sl = polyline(smoothPts, 3, C.agent, 0.95);
        if (sl) shapes.push(sl);
        // Velocity-spaced dots (minimum-jerk spacing!)
        const dotCount = Math.round(refineTau * 14);
        for (let k = 0; k <= dotCount; k++) {
          const p = evalCubicBezier(pStart, cp1, cp2, pEnd, minimumJerk(k / 14));
          shapes.push(dot(p.x, p.y, 3.6, k === 14 ? C.emerald : C.cyan, C.white));
        }
        shapes.push(...pill(padX + padW - 224, padY + 10, 210, 22, "Agent refined: Minimum-Jerk ✓", C.agent, C.agentDeep));
      } else if (sketchTau > 0.05) {
        shapes.push(...pill(padX + padW - 196, padY + 10, 182, 22, "Zack sketching curve...", C.human, C.humanDeep));
      }

      // --- BOTTOM: Simultaneous Dual-Cursor Kanban Drag (3400..5400ms)! ---
      const bothDropped = tMs >= 5300;
      const dropMs = Math.max(0, tMs - 5300);
      shapes.push(
        box(leftColX, colTop, colW, colH, 0x131317, { radius: 12, border: C.border, borderWidth: 1 }),
        dot(leftColX + 18, colTop + 21, 4, C.indigo),
        txt(leftColX + 30, colTop + 14, `READY TO SHIP  ·  ${bothDropped ? 1 : 3}`, 11, C.muted, { bold: true, mono: true }),

        box(rightColX, colTop, colW, colH, tMs >= 4100 && !bothDropped ? 0x10221c : 0x131317, {
          radius: 12,
          border: tMs >= 4100 ? C.emerald : C.border,
          borderWidth: tMs >= 4100 ? 1.5 : 1,
        }),
        dot(rightColX + 18, colTop + 21, 4, C.emerald),
        txt(rightColX + 30, colTop + 14, `SHIPPED LIVE  ·  ${bothDropped ? 3 : 1}`, 11, C.emerald, { bold: true, mono: true }),
      );

      // Existing card in Shipped parts down smoothly to make room for BOTH incoming cards!
      const partY = tMs >= 4200 ? spring(0, 176, tMs - 4200, 360, 28) : 0;
      shapes.push(
        box(rightColX + 14, colTop + 44 + partY, cardW, cardH, C.card, { radius: 10, border: C.border, borderWidth: 1 }),
        txt(rightColX + 30, colTop + 60 + partY, "OKLCH Adaptive Contrast", 13, C.ink, { bold: true }),
        ...pill(rightColX + 30, colTop + 86 + partY, 76, 22, "Shipped", C.emerald, C.panel),
      );
      // Third remaining card in Ready slides up cleanly!
      const leftUp = tMs >= 3700 ? spring(0, -176, tMs - 3700, 360, 28) : 0;
      shapes.push(
        box(leftColX + 14, colTop + 220 + leftUp, cardW, cardH, C.card, { radius: 10, border: C.border, borderWidth: 1 }),
        txt(leftColX + 30, colTop + 236 + leftUp, "VoiceOver Native Tree", 13, C.ink, { bold: true }),
        ...pill(leftColX + 30, colTop + 262 + leftUp, 66, 22, "Ready", C.indigo, C.panel),
      );

      // DUAL SIMULTANEOUS DRAGS! Zack drags Card 1 (3400..5150ms), Agent drags Card 2 (3550..5300ms)!
      const hDragTau = clamp((tMs - 3400) / 1750, 0, 1);
      const aDragTau = clamp((tMs - 3550) / 1750, 0, 1);
      const hDragging = tMs >= 3400 && tMs < 5150;
      const aDragging = tMs >= 3550 && tMs < 5300;

      const hs = minimumJerk(hDragTau);
      const as = minimumJerk(aDragTau);
      const hCardX = lerp(hCardStart.x, hCardEnd.x, hs);
      const hCardY = lerp(hCardStart.y, hCardEnd.y, hs) - Math.sin(hs * Math.PI) * 34;
      const aCardX = lerp(aCardStart.x, aCardEnd.x, as);
      const aCardY = lerp(aCardStart.y, aCardEnd.y, as) + Math.sin(as * Math.PI) * 28; // Opposing gentle arc so they never collide!

      const hMorph = tMs >= 5150 ? clamp((tMs - 5150) / 300, 0, 1) : 0;
      const aMorph = tMs >= 5300 ? clamp((tMs - 5300) / 300, 0, 1) : 0;

      // Render Zack's dragged card ("OAuth Passkeys")
      if (hDragging) shapes.push(box(hCardX + 5, hCardY + 10, cardW, cardH, 0x000000, { radius: 10, alpha: 0.45 }));
      const hCol = lerpColor(C.indigo, C.emerald, hMorph);
      shapes.push(
        box(hCardX, hCardY, cardW, cardH, hDragging ? 0x241d12 : C.cardHi, {
          radius: 10,
          border: hDragging ? C.human : hMorph > 0.5 ? C.emerald : C.borderHi,
          borderWidth: hDragging || hMorph > 0.5 ? 2 : 1,
        }),
        txt(hCardX + 16, hCardY + 16, "OAuth Passkeys", 14, C.ink, { bold: true }),
        ...pill(hCardX + 16, hCardY + 42, hMorph > 0.5 ? 88 : 74, 22, hMorph > 0.5 ? "✓ Shipped" : "Ready", hCol, C.panel, hCol),
      );

      // Render Agent's dragged card ("Metal 120Hz")
      if (aDragging) shapes.push(box(aCardX + 5, aCardY + 10, cardW, cardH, 0x000000, { radius: 10, alpha: 0.45 }));
      const aCol = lerpColor(C.indigo, C.emerald, aMorph);
      shapes.push(
        box(aCardX, aCardY, cardW, cardH, aDragging ? 0x201833 : C.cardHi, {
          radius: 10,
          border: aDragging ? C.agent : aMorph > 0.5 ? C.emerald : C.borderHi,
          borderWidth: aDragging || aMorph > 0.5 ? 2 : 1,
        }),
        txt(aCardX + 16, aCardY + 16, "Metal 120Hz Compositor", 14, C.ink, { bold: true }),
        ...pill(aCardX + 16, aCardY + 42, aMorph > 0.5 ? 88 : 74, 22, aMorph > 0.5 ? "✓ Shipped" : "Ready", aCol, C.panel, aCol),
      );

      // --- CURSORS ---
      let hx: number;
      let hy: number;
      if (tMs < 200) {
        hx = pStart.x;
        hy = pStart.y;
      } else if (tMs < 1650) {
        const last = roughPts.at(-1)!;
        hx = last.x;
        hy = last.y;
      } else if (tMs < 3400) {
        const s = minimumJerk(clamp((tMs - 2550) / 800, 0, 1));
        hx = lerp(pEnd.x, hCardStart.x + 170, s);
        hy = lerp(pEnd.y, hCardStart.y + 38, s);
      } else {
        hx = hCardX + 170;
        hy = hCardY + 38;
      }

      let ax: number;
      let ay: number;
      if (tMs < 1850) {
        const s = minimumJerk(clamp((tMs - 1100) / 700, 0, 1));
        ax = lerp(padX + padW - 80, pStart.x + 10, s);
        ay = lerp(padY + 110, pStart.y - 6, s);
      } else if (tMs < 2850) {
        const p = evalCubicBezier(pStart, cp1, cp2, pEnd, minimumJerk(refineTau));
        ax = p.x;
        ay = p.y;
      } else if (tMs < 3550) {
        const s = minimumJerk(clamp((tMs - 2850) / 680, 0, 1));
        ax = lerp(pEnd.x, aCardStart.x + 190, s);
        ay = lerp(pEnd.y, aCardStart.y + 38, s);
      } else {
        ax = aCardX + 190;
        ay = aCardY + 38;
      }

      if ((tMs >= 200 && tMs < 1650) || (tMs >= 2550 && tMs < 5150)) {
        hTrail.push({ x: hx, y: hy });
        if (hTrail.length > 12) hTrail.shift();
      } else {
        hTrail.length = 0;
      }
      if (tMs >= 1850 && tMs < 5300) {
        aTrail.push({ x: ax, y: ay });
        if (aTrail.length > 12) aTrail.shift();
      } else {
        aTrail.length = 0;
      }

      shapes.push(
        ...cursorShapes(ax, ay, { color: C.agent, label: "Agent", trail: aTrail, pressed: aDragging || (tMs >= 1850 && tMs < 2850) }),
        ...cursorShapes(hx, hy, { color: C.human, label: "Zack", trail: hTrail, pressed: hDragging || (tMs >= 200 && tMs < 1600) }),
      );

      if (dropMs > 180) {
        const doneA = ease(clamp((dropMs - 180) / 300, 0, 1), "out");
        shapes.push(...pill(leftColX + 14, colTop + 264, 246, 28, "✓ Both shipped in sync · 0 conflicts", C.emerald, C.emeraldDeep, C.emerald, doneA));
      }

      const fadeOut = f > total - 16 ? ease((f - (total - 16)) / 16, "in") : 0;
      shapes.push(...fadeOverlay(Math.max(fadeIn, fadeOut)));
      await emit(shapes);
    }
  }

  // =========================================================================
  // SCENE 5 (0:22.9 – 0:26.0 · 186 frames): HERO END CARD WITH INTERTWINING CURSORS
  // =========================================================================
  {
    const total = 186;
    const hTrail: { x: number; y: number }[] = [];
    const aTrail: { x: number; y: number }[] = [];
    for (let f = 0; f < total; f++) {
      const tMs = (f / FPS) * 1000;
      const shapes: Shape[] = [];
      const a = ease(clamp(tMs / 350, 0, 1), "out");

      shapes.push(box(200, 150, 880, 420, 0x120f1c, { radius: 44, alpha: 0.65 * a }));
      const yLogo = spring(240, 204, tMs, 380, 28);
      shapes.push(
        txt(520, yLogo, "DOOMED", 54, C.ink, { bold: true, alpha: a }),
        txt(272, yLogo + 82, "Humans and agents. Moving together at 120 FPS.", 28, C.agent, { bold: true, alpha: a }),
      );

      // Intertwining dual cursor glide settling beneath the tagline!
      const tau = clamp((tMs - 150) / 1100, 0, 1);
      const s = minimumJerk(tau);
      const hx = lerp(290, 560, s);
      const hy = 398 - Math.sin(s * Math.PI * 2) * 28;
      const ax = lerp(990, 710, s);
      const ay = 398 + Math.sin(s * Math.PI * 2) * 28;
      if (tau < 0.99) {
        hTrail.push({ x: hx, y: hy });
        aTrail.push({ x: ax, y: ay });
        if (hTrail.length > 18) hTrail.shift();
        if (aTrail.length > 18) aTrail.shift();
      }
      shapes.push(
        ...cursorShapes(hx, hy, { color: C.human, label: "Zack", trail: hTrail, alpha: a }),
        ...cursorShapes(ax, ay, { color: C.agent, label: "Agent", trail: aTrail, alpha: a }),
      );

      const caps = [
        { label: "Live Co-Presence", col: C.human },
        { label: "Polite Cursor SDF", col: C.agent },
        { label: "Motion X-Ray", col: C.cyan },
        { label: "Taste Gallery", col: C.emerald },
        { label: "120 FPS Native", col: C.indigo },
      ];
      let px = 224;
      const pillA = ease(clamp((tMs - 320) / 350, 0, 1), "out");
      for (const cap of caps) {
        const pw = cap.label.length * 7.8 + 28;
        shapes.push(...pill(px, 478, pw, 32, cap.label, cap.col, C.card, C.borderHi, pillA));
        px += pw + 12;
      }

      shapes.push(txt(428, 542, "doomed start  ·  doomed drive  ·  doomed motion", 14, C.muted, { mono: true, alpha: pillA }));
      await emit(shapes);
    }
  }

  ffmpeg.stdin.end();
  const [exitCode, stderr] = await Promise.all([ffmpeg.exited, new Response(ffmpeg.stderr).text()]);
  releaseContext(ctx);
  if (exitCode !== 0) throw new Error(`ffmpeg failed (code ${exitCode}):\n${stderr}`);
  console.log(`Rendered ${frameCount} frames (${(frameCount / FPS).toFixed(1)}s @ ${FPS} FPS, ${pxW}x${pxH}) -> ${OUT_PATH}`);
}

await main();
