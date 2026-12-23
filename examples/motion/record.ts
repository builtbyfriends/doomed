// Renders a 16:9 1080p60 product & interaction marketing video for Doomed's agent motion intelligence:
//   Scene 1 (0:00–0:02.6): Kinetic obsidian title card + live spacing-dot spring curve
//   Scene 2 (0:02.6–0:09.4): Before vs. After split-screen ("AI Motion Slop" vs "Motion Vision") + live X-Ray scanner sweep
//   Scene 3 (0:09.4–0:14.4): Live 4-personality tactile card showcase (Crisp / Balanced / Expressive / Reduced)
//   Scene 4 (0:14.4–0:20.4): Real dark-mode Pulse workspace — legible hover-safe arc around "Delete Staging" + mid-flight PR interception
//   Scene 5 (0:20.4–0:25.2): Tactile Kanban card drag ("Metal 120Hz Compositor" lifted from In Review -> Shipped with live spring parting + OKLab morph)
//   Scene 6 (0:25.2–0:28.0): Hero end card
//
// Powered by Doomed's real closed-form spring physics, OKLab color lerp, Fitts + minimum-jerk + SDF pointer planner,
// and native CoreGraphics Retina rendering piped directly to ffmpeg.
//
// Usage: bun examples/motion/record.ts [output.mp4]
import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { clamp, ease, lerp, lerpColor, spring } from "../../packages/doomed/src/ui/motion";
import { evalCubicBezier, minimumJerk, planPointerPath, retargetPointerPath } from "../../packages/doomed/src/ui/pointer";
import { MOTION_PERSONALITIES, type MotionPersonality } from "../../packages/doomed/src/ui/tokens";
import type { Area, Box, Line, Shape, TextLine } from "../../packages/doomed/src/window";
import { bitmapContext, drawArea, releaseContext } from "../../packages/doomed/src/window/macos-draw";
import { withAutoreleasePool } from "../../packages/doomed/src/window/objc";

const FPS = 60;
const SCALE = 1.5; // 1280 x 720 logical -> exact 1920 x 1080 Full HD Retina
const W = 1280;
const H = 720;
const OUT_PATH = resolve(process.argv[2] ?? resolve(import.meta.dir, "../../docs/media/motion-intelligence.mp4"));

// Obsidian luxury palette (matches Doomed dark editorial identity)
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
  violet: 0x9b6bff,
  violetDeep: 0x2b1d4a,
  indigo: 0x6085ff,
  cyan: 0x38bdf8,
  emerald: 0x34d399,
  emeraldDeep: 0x103326,
  amber: 0xfbbf24,
  amberDeep: 0x38280b,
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
    txt(x + 12, y + Math.round((h - 11) / 2) - 1, label, 11, fg, { bold: true, alpha }),
  ];
}

function agentCursorShapes(
  x: number,
  y: number,
  opts: { trail?: { x: number; y: number }[]; pressed?: boolean; color?: number; label?: string; alpha?: number } = {},
): Shape[] {
  const color = opts.color ?? C.violet;
  const alpha = opts.alpha ?? 1;
  const out: Shape[] = [];
  if (opts.trail && opts.trail.length >= 2) {
    const n = opts.trail.length;
    for (let i = 1; i < n; i++) {
      const ratio = i / (n - 1);
      const seg = polyline([opts.trail[i - 1]!, opts.trail[i]!], 1.5 + ratio * 3, color, (0.06 + ratio * 0.45) * alpha);
      if (seg) out.push(seg);
    }
  }
  if (opts.pressed) {
    out.push(dot(x, y, 16, color, color, 0.22 * alpha), dot(x, y, 9, color, C.white, 0.35 * alpha));
  }
  // Crisp vector cursor polygon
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
  if (opts.label) {
    const pw = Math.max(50, opts.label.length * 7 + 16);
    out.push(
      box(x + 14, y + 16, pw, 22, color, { radius: 11, alpha }),
      txt(x + 22, y + 20, opts.label, 11, C.white, { bold: true, alpha }),
    );
  }
  return out;
}

function windowFrame(x: number, y: number, w: number, h: number, title: string, alpha = 1): Shape[] {
  return [
    box(x, y, w, h, C.panel, { radius: 14, border: C.border, borderWidth: 1, alpha }),
    box(x + 1, y + 1, w - 2, 36, 0x141418, { radius: 13, alpha }),
    box(x + 1, y + 26, w - 2, 11, 0x141418, { alpha }),
    box(x + 1, y + 37, w - 2, 1, C.border, { alpha }),
    dot(x + 18, y + 19, 5.5, 0xff5f57, undefined, alpha),
    dot(x + 36, y + 19, 5.5, 0xfebc2e, undefined, alpha),
    dot(x + 54, y + 19, 5.5, 0x28c840, undefined, alpha),
    txt(x + Math.round(w / 2) - Math.round(title.length * 3.4), y + 12, title, 12, C.muted, { bold: true, alpha }),
  ];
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
  const writeFrame = async (repeat = 1) => {
    for (let r = 0; r < repeat; r++) {
      ffmpeg.stdin.write(pixels);
      await ffmpeg.stdin.flush();
      frameCount++;
    }
  };
  const emit = async (shapes: Shape[], repeat = 1) => {
    withAutoreleasePool(() => {
      drawArea(ctx, shapes, { x: 0, y: 0, width: W, height: H }, C.bg, SCALE);
    });
    await writeFrame(repeat);
  };

  // =========================================================================
  // SCENE 1 (0:00 – 0:02.6 · 156 frames): KINETIC TITLE CARD
  // =========================================================================
  {
    const total = 156;
    for (let f = 0; f < total; f++) {
      const tMs = (f / FPS) * 1000;
      const shapes: Shape[] = [];

      // Subtle atmospheric backdrop bars
      shapes.push(box(240, 200, 800, 320, 0x120f1c, { radius: 40, alpha: 0.55 }));

      // Main headline springs up smoothly
      const hY = spring(320, 260, tMs, 380, 28);
      const hA = ease(clamp(tMs / 280, 0, 1), "out");
      shapes.push(txt(260, hY, "Agents don't just write animations.", 44, C.ink, { bold: true, alpha: hA }));

      // Second line enters 480ms later in luminous violet
      const sMs = Math.max(0, tMs - 480);
      const sY = spring(365, 326, sMs, 360, 26);
      const sA = ease(clamp(sMs / 320, 0, 1), "out");
      shapes.push(txt(390, sY, "Now they see how motion feels.", 34, C.violet, { bold: true, alpha: sA }));

      // Live glowing spring curve with 24ms spacing dots below headline
      const waveMs = Math.max(0, tMs - 650);
      const drawFrac = ease(clamp(waveMs / 900, 0, 1), "out");
      const waveX = 320;
      const waveY = 448;
      const waveW = 640;
      const wavePts: { x: number; y: number }[] = [];
      const steps = Math.max(2, Math.round(drawFrac * 60));
      for (let i = 0; i <= steps; i++) {
        const frac = i / 60;
        const val = spring(0, 1, frac * 650, 280, 16);
        wavePts.push({ x: waveX + frac * waveW, y: waveY - val * 52 + 26 });
      }
      shapes.push(box(waveX, waveY - 26, waveW, 1, C.border, { alpha: 0.7 * sA }));
      const line = polyline(wavePts, 2.5, C.violet, 0.9 * sA);
      if (line) shapes.push(line);
      for (let i = 0; i < wavePts.length; i += 4) {
        const p = wavePts[i]!;
        const speed = i > 0 ? Math.abs(p.y - wavePts[i - 1]!.y) : 0;
        const col = speed > 2.2 ? C.amber : speed > 0.8 ? C.violet : C.cyan;
        shapes.push(dot(p.x, p.y, i === wavePts.length - 1 ? 5 : 3.5, col, C.white, sA));
      }

      const fadeOut = f > total - 18 ? ease((f - (total - 18)) / 18, "in") : 0;
      shapes.push(...fadeOverlay(fadeOut));
      await emit(shapes);
    }
  }

  // =========================================================================
  // SCENE 2 (0:02.6 – 0:09.6 · 420 frames): BEFORE vs. AFTER + X-RAY SCANNER
  // =========================================================================
  {
    const total = 420;
    // Six real product release cards in a 3x2 grid
    const CARDS = [
      { id: "Deploy API v4", tag: "Ready", col: C.emerald },
      { id: "Metal 120Hz", tag: "GPU", col: C.cyan },
      { id: "Zero-Copy Sync", tag: "Core", col: C.indigo },
      { id: "OAuth Passkeys", tag: "Auth", col: C.violet },
      { id: "Edge Caching", tag: "Perf", col: C.amber },
      { id: "VoiceOver Tree", tag: "A11y", col: C.emerald },
    ];
    // Chaotic scramble indices (6 opposing crossing directions!)
    const CHAOS_DEST = [4, 2, 5, 1, 3, 0];

    const slotPos = (ox: number, oy: number, idx: number, cardW: number, cardH: number, gap: number) => ({
      x: ox + (idx % 3) * (cardW + gap),
      y: oy + Math.floor(idx / 3) * (cardH + gap),
    });

    for (let f = 0; f < total; f++) {
      const tMs = (f / FPS) * 1000;
      const shapes: Shape[] = [];
      const fadeIn = f < 16 ? 1 - ease(f / 16, "out") : 0;

      // Top editorial header
      shapes.push(
        txt(56, 30, "Same prompt. One agent is blind to motion. One sees it.", 30, C.ink, { bold: true }),
        txt(56, 70, "Doomed renders live Motion X-Rays so agents spot collisions and rubbery bounce automatically.", 15, C.muted),
      );

      const leftX = 56;
      const rightX = 656;
      const boardY = 122;
      const boardW = 568;
      const boardH = 528;
      const cardW = 166;
      const cardH = 88;
      const gap = 14;
      const gridOx = 22;
      const gridOy = 124;

      // Board headers
      shapes.push(
        ...windowFrame(leftX, boardY, boardW, boardH, "Pulse — Without Motion Vision"),
        ...windowFrame(rightX, boardY, boardW, boardH, "Pulse — With Doomed Motion X-Ray"),
        ...pill(leftX + 22, boardY + 52, 168, 28, "BEFORE · AI MOTION SLOP", C.rose, C.roseDeep),
        ...pill(rightX + 22, boardY + 52, 186, 28, "AFTER · AGENT REFINED", C.emerald, C.emeraldDeep),
      );

      // Action trigger fires at t = 600ms
      const animMs = Math.max(0, tMs - 600);
      // X-Ray scanner sweeps from t = 2700ms to 3600ms and holds X-Ray on until end!
      const scanFrac = ease(clamp((tMs - 2700) / 950, 0, 1), "inOut");
      const xrayOn = tMs >= 2700;

      // --- LEFT BOARD: Chaotic crossing scatter + jelly toast ---
      const leftGridX = leftX + gridOx;
      const leftGridY = boardY + gridOy;
      const leftPaths: { start: { x: number; y: number }; end: { x: number; y: number }; samples: { x: number; y: number }[] }[] = [];

      for (let i = 0; i < 6; i++) {
        const card = CARDS[i]!;
        const from = slotPos(leftGridX, leftGridY, i, cardW, cardH, gap);
        const to = slotPos(leftGridX, leftGridY, CHAOS_DEST[i]!, cardW, cardH, gap);
        // Under-damped bouncy scramble
        const px = animMs > 0 ? spring(from.x, to.x, animMs, 260, 12) : from.x;
        const py = animMs > 0 ? spring(from.y, to.y, animMs, 260, 12) : from.y;
        shapes.push(
          box(px, py, cardW, cardH, C.card, { radius: 10, border: C.borderHi, borderWidth: 1 }),
          txt(px + 14, py + 16, card.id, 13, C.ink, { bold: true }),
          ...pill(px + 14, py + 48, 66, 22, card.tag, card.col, C.panel),
        );
        const samples: { x: number; y: number }[] = [];
        for (let st = 0; st <= 640; st += 32) {
          samples.push({
            x: spring(from.x, to.x, st, 260, 12) + cardW / 2,
            y: spring(from.y, to.y, st, 260, 12) + cardH / 2,
          });
        }
        leftPaths.push({
          start: { x: from.x + cardW / 2, y: from.y + cardH / 2 },
          end: { x: to.x + cardW / 2, y: to.y + cardH / 2 },
          samples,
        });
      }

      // Wildly bouncing jelly toast at bottom of Left board
      const jellyY = animMs > 180 ? spring(boardY + boardH - 20, boardY + 370, animMs - 180, 420, 4.2) : boardY + boardH + 20;
      const leftClip: Area = { x: leftX + 2, y: boardY + 38, width: boardW - 4, height: boardH - 40 };
      if (animMs > 180) {
        shapes.push(
          box(leftX + 22, jellyY, boardW - 44, 58, C.roseDeep, { radius: 10, border: C.rose, borderWidth: 1.5, clip: leftClip }),
          txt(leftX + 40, jellyY + 12, "Release v4.2 Published", 14, C.ink, { bold: true, clip: leftClip }),
          txt(leftX + 40, jellyY + 33, "Jelly spring: 73% overshoot ringing wildly", 11, C.rose, { clip: leftClip }),
        );
      }

      // --- RIGHT BOARD: Calm coherent shift + crisp tactile toast ---
      const rightGridX = rightX + gridOx;
      const rightGridY = boardY + gridOy;
      const bannerH = animMs > 0 ? spring(0, 62, animMs, 420, 32) : 0;
      const bannerA = animMs > 0 ? clamp(animMs / 180, 0, 1) : 0;

      if (bannerH > 2) {
        shapes.push(
          box(rightX + 22, rightGridY, boardW - 44, bannerH, C.emeraldDeep, { radius: 10, border: C.emerald, borderWidth: 1, alpha: bannerA }),
          txt(rightX + 40, rightGridY + 12, "Release v4.2 Ready — Priority Queue Promoted", 13, C.emerald, { bold: true, alpha: bannerA }),
          txt(rightX + 40, rightGridY + 33, "All 6 cards glide down in 1 unified common-fate group", 11, C.ink, { alpha: bannerA * 0.85 }),
        );
      }
      const shiftY = animMs > 0 ? spring(0, 76, animMs, 420, 32) : 0;
      const rightPaths: { samples: { x: number; y: number }[] }[] = [];
      for (let i = 0; i < 6; i++) {
        const card = CARDS[i]!;
        const p = slotPos(rightGridX, rightGridY + shiftY, i, cardW, cardH, gap);
        shapes.push(
          box(p.x, p.y, cardW, cardH, C.card, { radius: 10, border: C.border, borderWidth: 1 }),
          txt(p.x + 14, p.y + 16, card.id, 13, C.ink, { bold: true }),
          ...pill(p.x + 14, p.y + 48, 66, 22, card.tag, card.col, C.panel),
        );
        const samples: { x: number; y: number }[] = [];
        for (let st = 0; st <= 360; st += 28) {
          const sy = spring(0, 76, st, 420, 32);
          const base = slotPos(rightGridX, rightGridY, i, cardW, cardH, gap);
          samples.push({ x: base.x + cardW / 2, y: base.y + sy + cardH / 2 });
        }
        rightPaths.push({ samples });
      }

      // --- LIVE X-RAY SCANNER REVEAL ---
      if (xrayOn) {
        const scanY = boardY + 42 + scanFrac * (boardH - 56);
        const revealedClipL: Area = { x: leftX + 2, y: boardY + 40, width: boardW - 4, height: Math.max(1, scanY - (boardY + 40)) };
        const revealedClipR: Area = { x: rightX + 2, y: boardY + 40, width: boardW - 4, height: Math.max(1, scanY - (boardY + 40)) };

        // Left X-Ray: tangled red/amber paths + pulsing red collision rings!
        for (const lp of leftPaths) {
          const pl = polyline(lp.samples, 2.2, C.rose, 0.85, revealedClipL);
          if (pl) shapes.push(pl);
          for (let k = 0; k < lp.samples.length; k += 2) {
            const sp = lp.samples[k]!;
            if (sp.y <= scanY) shapes.push(dot(sp.x, sp.y, 3.2, k > lp.samples.length / 2 ? C.rose : C.amber, C.white, 0.9));
          }
        }
        // Highlight actual crossing intersections on Left board with pulsing red halos!
        const pulse = 1 + 0.25 * Math.sin(tMs * 0.015);
        const cross1 = { x: leftGridX + cardW + gap + cardW * 0.25, y: leftGridY + cardH + gap * 0.5 };
        const cross2 = { x: leftGridX + cardW * 2 + gap * 1.5, y: leftGridY + cardH + gap * 0.5 };
        if (cross1.y <= scanY) {
          shapes.push(
            dot(cross1.x, cross1.y, 16 * pulse, C.rose, C.rose, 0.25),
            dot(cross1.x, cross1.y, 7, C.rose, C.white, 1),
            dot(cross2.x, cross2.y, 16 * pulse, C.rose, C.rose, 0.25),
            dot(cross2.x, cross2.y, 7, C.rose, C.white, 1),
          );
        }
        // Jelly overshoot trail dots on Left toast
        for (let st = 0; st <= 900; st += 30) {
          const ty = spring(boardY + boardH - 20, boardY + 370, st, 420, 4.2) + 29;
          if (ty <= scanY) shapes.push(dot(leftX + boardW - 50, ty, 3.5, ty < boardY + 395 ? C.rose : C.amber, undefined, 0.9));
        }

        // Right X-Ray: crisp parallel cyan/emerald vertical dot columns!
        for (const rp of rightPaths) {
          const pl = polyline(rp.samples, 2.2, C.cyan, 0.85, revealedClipR);
          if (pl) shapes.push(pl);
          for (const sp of rp.samples) {
            if (sp.y <= scanY) shapes.push(dot(sp.x, sp.y, 3, C.emerald, C.white, 0.9));
          }
        }

        // Glowing scanner beam during active sweep
        if (scanFrac < 0.99) {
          shapes.push(
            box(leftX + 4, scanY - 2, boardW - 8, 3, C.violet, { alpha: 0.95 }),
            box(leftX + 4, scanY - 14, boardW - 8, 14, C.violet, { alpha: 0.14 }),
            box(rightX + 4, scanY - 2, boardW - 8, 3, C.emerald, { alpha: 0.95 }),
            box(rightX + 4, scanY - 14, boardW - 8, 14, C.emerald, { alpha: 0.14 }),
          );
        }

        // Bottom verdict pills fade in once scan finishes
        const verdictA = ease(clamp((tMs - 3450) / 300, 0, 1), "out");
        if (verdictA > 0.02) {
          shapes.push(
            box(leftX + 22, boardY + boardH - 64, boardW - 44, 44, C.roseDeep, { radius: 10, border: C.rose, borderWidth: 1.5, alpha: verdictA }),
            txt(leftX + 38, boardY + boardH - 49, "✗  2 mid-flight collisions · 1.46 bits chaos · 73% jelly bounce", 13, C.rose, { bold: true, alpha: verdictA }),
            box(rightX + 22, boardY + boardH - 64, boardW - 44, 44, C.emeraldDeep, { radius: 10, border: C.emerald, borderWidth: 1.5, alpha: verdictA }),
            txt(rightX + 38, boardY + boardH - 49, "✓  0 collisions · 0.00 bits entropy · 4% calm tactile settle", 13, C.emerald, { bold: true, alpha: verdictA }),
          );
        }
      }

      // Clean bottom caption strip
      shapes.push(
        txt(56, 672, "MOTION X-RAY  ·  ", 13, C.violet, { bold: true, mono: true }),
        txt(196, 672, "One static composite image lets any AI agent spot visual chaos, overshoot, and collisions.", 14, C.muted),
      );

      const fadeOut = f > total - 16 ? ease((f - (total - 16)) / 16, "in") : 0;
      shapes.push(...fadeOverlay(Math.max(fadeIn, fadeOut)));
      await emit(shapes);
    }
  }

  // =========================================================================
  // SCENE 3 (0:09.6 – 0:14.6 · 300 frames): LIVE 4-PERSONALITY TASTE GALLERY
  // =========================================================================
  {
    const total = 300;
    const PRESETS: { name: MotionPersonality; label: string; sub: string; stats: string; accent: number }[] = [
      { name: "crisp", label: "Crisp", sub: "Zero bounce · Utility speed", stats: "190ms · 0% overshoot", accent: C.cyan },
      { name: "balanced", label: "Balanced", sub: "Tactile spring · Default feel", stats: "320ms · 5% overshoot", accent: C.violet },
      { name: "expressive", label: "Expressive", sub: "Playful bounce · Consumer delight", stats: "530ms · 18% overshoot", accent: C.amber },
      { name: "reduced", label: "Reduced", sub: "WCAG 2.3.3 · Cross-fade only", stats: "220ms · 0px spatial", accent: C.emerald },
    ];

    for (let f = 0; f < total; f++) {
      const tMs = (f / FPS) * 1000;
      const shapes: Shape[] = [];
      const fadeIn = f < 14 ? 1 - ease(f / 14, "out") : 0;

      shapes.push(
        txt(56, 36, "Calibrate motion taste once. No magic bezier numbers.", 34, C.ink, { bold: true }),
        txt(56, 82, "Four live physical personalities — watch every card and displacement curve move in real time.", 15, C.muted),
      );

      // Trigger forward at t=400ms, reverse at t=2600ms so viewer FEELS two live beats!
      const cycle1 = tMs >= 400 && tMs < 2600;
      const cycle2 = tMs >= 2600;
      const elapsed = cycle2 ? tMs - 2600 : cycle1 ? tMs - 400 : 0;
      const activeLock = tMs >= 3200; // Lock onto Balanced!

      const colW = 278;
      const colGap = 18;
      const startX = 56;
      const colY = 134;
      const colH = 510;

      for (let i = 0; i < 4; i++) {
        const p = PRESETS[i]!;
        const sp = MOTION_PERSONALITIES[p.name].spring.spatial;
        const cx = startX + i * (colW + colGap);
        const isSelected = activeLock && p.name === "balanced";

        // Card container
        shapes.push(
          box(cx, colY, colW, colH, isSelected ? 0x161224 : C.panel, {
            radius: 14,
            border: isSelected ? C.violet : C.border,
            borderWidth: isSelected ? 2.5 : 1,
          }),
          txt(cx + 20, colY + 20, p.label, 22, isSelected ? C.violet : C.ink, { bold: true }),
          txt(cx + 20, colY + 50, p.sub, 12, C.muted),
          ...pill(cx + 20, colY + 76, 174, 24, p.stats, p.accent, C.card),
        );

        if (isSelected) {
          const badgeA = ease(clamp((tMs - 3200) / 260, 0, 1), "out");
          shapes.push(...pill(cx + colW - 102, colY + 20, 84, 26, "✓ Selected", C.white, C.violet, C.violet, badgeA));
        }

        // Live displacement curve box (shared 700ms time axis!)
        const gx = cx + 20;
        const gy = colY + 116;
        const gw = colW - 40;
        const gh = 74;
        const targetLineY = gy + gh - 14 - (1 / 1.35) * (gh - 24);
        shapes.push(
          box(gx, gy, gw, gh, C.bg, { radius: 8, border: C.border, borderWidth: 1 }),
          box(gx + 6, targetLineY, gw - 12, 1, C.borderHi, { alpha: 0.7 }),
        );
        if (p.name !== "reduced") {
          const curvePts: { x: number; y: number }[] = [];
          const drawMs = Math.min(700, elapsed);
          for (let ms = 0; ms <= drawMs; ms += 14) {
            const val = spring(0, 1, ms, sp.stiffness, sp.damping);
            curvePts.push({
              x: gx + 8 + (ms / 700) * (gw - 16),
              y: gy + gh - 14 - clamp(val / 1.35, 0, 1.05) * (gh - 24),
            });
          }
          const cl = polyline(curvePts, 2.5, p.accent, 0.95);
          if (cl) shapes.push(cl);
          const tip = curvePts.at(-1);
          if (tip) shapes.push(dot(tip.x, tip.y, 4, p.accent, C.white));
        } else {
          // Flat opacity cross-fade indicator
          const aProg = clamp(elapsed / 220, 0, 1);
          shapes.push(
            box(gx + 10, gy + gh / 2 - 2, (gw - 20) * aProg, 4, C.emerald, { radius: 2, alpha: 0.9 }),
            txt(gx + 14, gy + 12, "opacity fade only · 0px travel", 10, C.emerald),
          );
        }

        // Live physical sliding preview card inside each personality column!
        const stageY = colY + 208;
        const stageH = 280;
        shapes.push(box(cx + 20, stageY, colW - 40, stageH, C.bg, { radius: 10, border: C.border, borderWidth: 1 }));

        const topPos = stageY + 18;
        const botPos = stageY + 160;
        let cardY = topPos;
        let cardAlpha = 1;
        if (p.name === "reduced") {
          // Instant position snap + clean opacity crossfade
          cardY = cycle1 ? botPos : topPos;
          cardAlpha = cycle1 || cycle2 ? clamp(elapsed / 220, 0.15, 1) : 1;
        } else if (cycle1) {
          cardY = spring(topPos, botPos, elapsed, sp.stiffness, sp.damping);
        } else if (cycle2) {
          cardY = spring(botPos, topPos, elapsed, sp.stiffness, sp.damping);
        }

        // Subtle spacing trail behind live moving card
        if (p.name !== "reduced" && (cycle1 || cycle2) && elapsed > 0 && elapsed < 750) {
          for (let back = 1; back <= 5; back++) {
            const bt = Math.max(0, elapsed - back * 28);
            const by = cycle1 ? spring(topPos, botPos, bt, sp.stiffness, sp.damping) : spring(botPos, topPos, bt, sp.stiffness, sp.damping);
            shapes.push(dot(cx + colW / 2, by + 44, 3.2, p.accent, undefined, 0.65 - back * 0.1));
          }
        }

        // Tactile release notification card
        shapes.push(
          box(cx + 32, cardY, colW - 64, 88, C.cardHi, { radius: 10, border: p.accent, borderWidth: 1.5, alpha: cardAlpha }),
          dot(cx + 50, cardY + 26, 5, p.accent, undefined, cardAlpha),
          txt(cx + 64, cardY + 19, "Deploy Ready", 13, C.ink, { bold: true, alpha: cardAlpha }),
          txt(cx + 44, cardY + 44, "v4.2.0 · Apple Silicon", 11, C.muted, { alpha: cardAlpha }),
          txt(cx + 44, cardY + 62, p.name === "reduced" ? "Zero spatial motion" : `k=${sp.stiffness} · c=${sp.damping}`, 10, p.accent, {
            mono: true,
            alpha: cardAlpha,
          }),
        );
      }

      shapes.push(
        txt(56, 672, "TASTE GALLERY  ·  ", 13, C.violet, { bold: true, mono: true }),
        txt(206, 672, "design: { motion: { preset: \"balanced\" } }  —  consistent across every screen automatically.", 14, C.muted, { mono: true }),
      );

      const fadeOut = f > total - 16 ? ease((f - (total - 16)) / 16, "in") : 0;
      shapes.push(...fadeOverlay(Math.max(fadeIn, fadeOut)));
      await emit(shapes);
    }
  }

  // =========================================================================
  // SCENE 4 (0:14.6 – 0:20.8 · 372 frames): REAL PULSE APP — LEGIBLE ARC + MID-FLIGHT INTERCEPTION
  // =========================================================================
  {
    const total = 372;
    const appX = 480;
    const appY = 48;
    const appW = 744;
    const appH = 624;

    // Key UI boxes inside Pulse workspace
    const draftBox: Area = { x: appX + 28, y: appY + 106, width: 112, height: 38 };
    const deleteBox: Area = { x: appX + 296, y: appY + 106, width: 152, height: 38 };
    const shipBox: Area = { x: appX + 574, y: appY + 106, width: 142, height: 38 };
    const prBaseY = appY + 188;
    const approveBtnBase: Area = { x: appX + 544, y: prBaseY + 18, width: 154, height: 36 };

    const draftCenter = { x: draftBox.x + draftBox.width / 2, y: draftBox.y + draftBox.height / 2 };
    const shipCenter = { x: shipBox.x + shipBox.width / 2, y: shipBox.y + shipBox.height / 2 };

    // Real Doomed SDF + Dragan legible path planner curving around Delete Staging!
    const safePath = planPointerPath(
      draftCenter,
      shipCenter,
      [deleteBox],
      { width: W, height: H },
      shipBox.width,
      1.6,
    );

    // Phase timing (in ms within Scene 4, total 6200ms):
    // 0..1050ms: Naive red ghost cursor shoots straight across Delete Staging -> triggers red danger hover!
    // 1150..2750ms: Doomed violet Agent Cursor glides smoothly AROUND Delete Staging -> clicks Ship v4.2!
    // 2950..5400ms: Agent Cursor launches toward Approve & Merge #42; at 3550ms CI banner drops in & shifts PR down 78px -> cursor bends mid-air & merges!

    const trail: { x: number; y: number }[] = [];
    let interceptPath = planPointerPath(
      shipCenter,
      { x: approveBtnBase.x + approveBtnBase.width / 2, y: approveBtnBase.y + approveBtnBase.height / 2 },
      [deleteBox],
      { width: W, height: H },
      approveBtnBase.width,
      1.8,
    );

    for (let f = 0; f < total; f++) {
      const tMs = (f / FPS) * 1000;
      const shapes: Shape[] = [];
      const fadeIn = f < 14 ? 1 - ease(f / 14, "out") : 0;

      // Left editorial column (signature Doomed style!)
      const step2Active = tMs >= 2950;
      shapes.push(
        txt(56, 86, "Agent hands that", 36, C.ink, { bold: true }),
        txt(56, 130, "move like a human.", 36, C.violet, { bold: true }),
        txt(56, 190, "No teleporting clicks or robotic lines.", 15, C.muted),
        // Editorial live step list
        box(56, 250, 376, 88, !step2Active ? 0x161224 : C.panel, {
          radius: 12,
          border: !step2Active ? C.violet : C.border,
          borderWidth: !step2Active ? 1.5 : 1,
        }),
        txt(76, 268, "01 · Curves around danger", 15, !step2Active ? C.ink : C.emerald, { bold: true }),
        txt(76, 294, "SDF obstacle clearance prevents accidental", 12, C.muted),
        txt(76, 312, "hover misfires on destructive controls.", 12, C.muted),

        box(56, 356, 376, 88, step2Active ? 0x161224 : C.panel, {
          radius: 12,
          border: step2Active ? C.violet : C.border,
          borderWidth: step2Active ? 1.5 : 1,
        }),
        txt(76, 374, "02 · Intercepts moving UI live", 15, step2Active ? C.ink : C.muted, { bold: true }),
        txt(76, 400, "Closed-loop tracking bends mid-flight", 12, C.muted),
        txt(76, 418, "when notifications shift the layout.", 12, C.muted),

        box(56, 462, 376, 88, C.panel, { radius: 12, border: C.border, borderWidth: 1 }),
        txt(76, 480, "03 · Drags with real momentum", 15, C.dim, { bold: true }),
        txt(76, 506, "Minimum-jerk velocity bells & tactile lift.", 12, C.dim),
      );

      // Right dark Pulse app window
      shapes.push(
        ...windowFrame(appX, appY, appW, appH, "Pulse — Release Workspace"),
        txt(appX + 28, appY + 56, "Release v4.2", 22, C.ink, { bold: true }),
        ...pill(appX + 186, appY + 57, 114, 24, "120 FPS Native", C.cyan, C.card),
      );

      // Determine states
      const naiveActive = tMs >= 150 && tMs < 1050;
      const naiveTau = clamp((tMs - 150) / 700, 0, 1);
      const naivePt = { x: lerp(draftCenter.x, shipCenter.x, naiveTau), y: lerp(draftCenter.y, shipCenter.y, naiveTau) };
      const dangerMisfired = naiveActive && naivePt.x >= deleteBox.x && naivePt.x <= deleteBox.x + deleteBox.width;

      const safeActive = tMs >= 1150 && tMs < 2950;
      const safeTau = clamp((tMs - 1150) / 1150, 0, 1);
      const shipClicked = tMs >= 2420;

      // CI Notification drops in at t = 3550ms!
      const ciMs = Math.max(0, tMs - 3550);
      const ciShift = ciMs > 0 ? spring(0, 78, ciMs, 420, 30) : 0;
      const ciAlpha = ciMs > 0 ? clamp(ciMs / 180, 0, 1) : 0;

      const interceptActive = tMs >= 2950;
      const interceptTau = clamp((tMs - 2950) / 1450, 0, 1);
      const merged = tMs >= 4520;
      const mergeMs = Math.max(0, tMs - 4520);

      // Live Approve button box (moves dynamically as CI toast drops in!)
      const liveApproveBox: Area = { ...approveBtnBase, y: approveBtnBase.y + ciShift };
      const liveApproveCenter = { x: liveApproveBox.x + liveApproveBox.width / 2, y: liveApproveBox.y + liveApproveBox.height / 2 };

      // Top action buttons
      const shipHover = safeActive && safeTau > 0.92;
      shapes.push(
        box(draftBox.x, draftBox.y, draftBox.width, draftBox.height, C.card, { radius: 8, border: C.borderHi, borderWidth: 1 }),
        txt(draftBox.x + 36, draftBox.y + 11, "Draft", 13, C.ink, { bold: true }),

        // Danger button lights up crimson when naive straight cursor hits it, stays calm during curved SDF arc!
        box(deleteBox.x, deleteBox.y, deleteBox.width, deleteBox.height, dangerMisfired ? 0x6b141a : C.roseDeep, {
          radius: 8,
          border: C.rose,
          borderWidth: dangerMisfired ? 2.5 : 1,
        }),
        txt(deleteBox.x + 24, deleteBox.y + 11, "Delete Staging", 13, dangerMisfired ? C.white : C.rose, { bold: true }),

        box(shipBox.x, shipBox.y, shipBox.width, shipBox.height, shipClicked ? C.emerald : shipHover ? 0x7c4dff : C.violet, {
          radius: 8,
          border: shipClicked ? C.emerald : C.violet,
          borderWidth: 1,
        }),
        txt(shipBox.x + (shipClicked ? 26 : 34), shipBox.y + 11, shipClicked ? "✓ Queued" : "Ship v4.2", 13, C.white, { bold: true }),
      );

      // Danger misfire callout during naive straight line demo
      if (naiveActive && naiveTau > 0.35) {
        shapes.push(
          ...pill(deleteBox.x - 10, deleteBox.y + 48, 174, 26, "✗ Naive line misfired!", C.rose, C.roseDeep, C.rose),
        );
      }

      // Live incoming CI banner (pushes PR cards down mid-flight!)
      if (ciShift > 2) {
        shapes.push(
          box(appX + 28, prBaseY, appW - 56, Math.min(62, ciShift - 6), C.emeraldDeep, {
            radius: 10,
            border: C.emerald,
            borderWidth: 1,
            alpha: ciAlpha,
          }),
          txt(appX + 48, prBaseY + 12, "✓  CI Passed — All 14 checks green on main", 13, C.emerald, { bold: true, alpha: ciAlpha }),
          txt(appX + 48, prBaseY + 32, "Layout shifted +78px mid-flight while Agent Cursor was en route", 11, C.ink, { alpha: ciAlpha * 0.85 }),
        );
      }

      // PR rows (shift smoothly downward!)
      const prRows = [
        { num: "#42", title: "120 FPS Post-Layout Spring Compositor", meta: "zack · +412 -38 · Approved", primary: true },
        { num: "#41", title: "Zero-Copy Metal Instanced Batching", meta: "maya · +289 -14 · Ready", primary: false },
        { num: "#40", title: "OKLCH Adaptive Contrast Tokens", meta: "alex · +164 -22 · Ready", primary: false },
      ];
      for (let i = 0; i < prRows.length; i++) {
        const pr = prRows[i]!;
        const ry = prBaseY + ciShift + i * 94;
        const mergeColor = pr.primary ? lerpColor(C.indigo, C.emerald, clamp(mergeMs / 260, 0, 1)) : C.cardHi;
        shapes.push(
          box(appX + 28, ry, appW - 56, 80, C.card, {
            radius: 12,
            border: pr.primary && merged ? C.emerald : C.border,
            borderWidth: pr.primary && merged ? 1.5 : 1,
          }),
          txt(appX + 48, ry + 16, `${pr.num}  ${pr.title}`, 15, C.ink, { bold: true }),
          txt(appX + 48, ry + 42, pr.meta, 12, C.muted),
        );
        if (pr.primary) {
          shapes.push(
            box(liveApproveBox.x, liveApproveBox.y, liveApproveBox.width, liveApproveBox.height, mergeColor, { radius: 8 }),
            txt(liveApproveBox.x + (merged ? 38 : 16), liveApproveBox.y + 10, merged ? "✓ Merged" : "Approve & Merge", 13, C.white, { bold: true }),
          );
        } else {
          shapes.push(...pill(appX + 610, ry + 26, 84, 26, "Review", C.muted, C.panel, C.borderHi));
        }
      }

      // --- CURSORS & TRAJECTORY OVERLAYS ---
      if (naiveActive) {
        const line = polyline([draftCenter, naivePt], 2, C.rose, 0.75);
        if (line) shapes.push(line);
        shapes.push(...agentCursorShapes(naivePt.x, naivePt.y, { color: C.rose, label: "Naive Bot" }));
      } else if (safeActive) {
        // Subtle SDF exclusion zone around Delete Staging + curved planned arc
        shapes.push(
          box(deleteBox.x - 8, deleteBox.y - 8, deleteBox.width + 16, deleteBox.height + 16, C.rose, {
            radius: 12,
            alpha: 0.08,
            border: C.rose,
            borderWidth: 1.2,
          }),
        );
        const arcPts: { x: number; y: number }[] = [];
        for (let k = 0; k <= 28; k++) arcPts.push(evalCubicBezier(safePath.start, safePath.cp1, safePath.cp2, safePath.end, k / 28));
        const arcLine = polyline(arcPts, 2, C.violet, 0.35);
        if (arcLine) shapes.push(arcLine);

        const cur = evalCubicBezier(safePath.start, safePath.cp1, safePath.cp2, safePath.end, minimumJerk(safeTau));
        if (safeTau < 1) {
          trail.push(cur);
          if (trail.length > 14) trail.shift();
        } else {
          trail.length = 0;
        }
        const pressed = tMs >= 2380 && tMs <= 2540;
        shapes.push(...agentCursorShapes(cur.x, cur.y, { trail, pressed, label: "Doomed Agent" }));
        if (safeTau > 0.35 && safeTau < 0.98) {
          shapes.push(...pill(deleteBox.x - 4, deleteBox.y + 48, 164, 24, "✓ 0 hover misfires", C.emerald, C.emeraldDeep));
        }
      } else if (interceptActive) {
        // Closed-loop retargeting as liveApproveCenter shifts downward!
        interceptPath = retargetPointerPath(interceptPath, liveApproveCenter);
        const arcPts: { x: number; y: number }[] = [];
        for (let k = 0; k <= 28; k++) arcPts.push(evalCubicBezier(interceptPath.start, interceptPath.cp1, interceptPath.cp2, interceptPath.end, k / 28));
        if (interceptTau < 0.98) {
          const arcLine = polyline(arcPts, 2, C.violet, 0.32);
          if (arcLine) shapes.push(arcLine);
        }
        const cur = evalCubicBezier(interceptPath.start, interceptPath.cp1, interceptPath.cp2, interceptPath.end, minimumJerk(interceptTau));
        if (interceptTau < 1) {
          trail.push(cur);
          if (trail.length > 14) trail.shift();
        } else {
          trail.length = 0;
        }
        const pressed = tMs >= 4460 && tMs <= 4620;
        shapes.push(...agentCursorShapes(cur.x, cur.y, { trail, pressed, label: "Doomed Agent" }));
      }

      const fadeOut = f > total - 14 ? ease((f - (total - 14)) / 14, "in") : 0;
      shapes.push(...fadeOverlay(Math.max(fadeIn, fadeOut)));
      await emit(shapes);
    }
  }

  // =========================================================================
  // SCENE 5 (0:20.8 – 0:25.6 · 288 frames): TACTILE KANBAN CARD DRAG + SPRING PARTING + OKLAB MORPH
  // =========================================================================
  {
    const total = 288;
    const appX = 480;
    const appY = 48;
    const appW = 744;
    const appH = 624;

    const colW = 216;
    const colGap = 18;
    const colX = (idx: number) => appX + 30 + idx * (colW + colGap);
    const colTop = appY + 132;
    const cardW = 192;
    const cardH = 96;
    const cardGap = 14;

    const dragStartPos = { x: colX(0) + 12, y: colTop + 44 };
    const dragEndPos = { x: colX(2) + 12, y: colTop + 44 };
    const grabOffset = { x: 112, y: 46 };
    const approachStart = { x: appX + 610, y: appY + 90 };
    const trail: { x: number; y: number }[] = [];

    for (let f = 0; f < total; f++) {
      const tMs = (f / FPS) * 1000;
      const shapes: Shape[] = [];
      const fadeIn = f < 14 ? 1 - ease(f / 14, "out") : 0;

      // Left editorial column — step 3 highlighted!
      shapes.push(
        txt(56, 86, "Agent hands that", 36, C.ink, { bold: true }),
        txt(56, 130, "move like a human.", 36, C.violet, { bold: true }),
        txt(56, 190, "Physical direct manipulation at 120 FPS.", 15, C.muted),

        box(56, 250, 376, 88, C.panel, { radius: 12, border: C.border, borderWidth: 1 }),
        txt(76, 268, "✓  01 · Curves around danger", 15, C.emerald, { bold: true }),
        txt(76, 294, "SDF obstacle clearance prevents misfires.", 12, C.muted),

        box(56, 356, 376, 88, C.panel, { radius: 12, border: C.border, borderWidth: 1 }),
        txt(76, 374, "✓  02 · Intercepts moving UI live", 15, C.emerald, { bold: true }),
        txt(76, 400, "Tracks live springs without stale clicks.", 12, C.muted),

        box(56, 462, 376, 88, 0x161224, { radius: 12, border: C.violet, borderWidth: 1.5 }),
        txt(76, 480, "03 · Drags with real momentum", 15, C.ink, { bold: true }),
        txt(76, 506, "Minimum-jerk velocity bells, tactile lift,", 12, C.muted),
        txt(76, 524, "spring sibling parting & OKLab status morph.", 12, C.muted),
      );

      // Right dark Pulse Board window
      shapes.push(
        ...windowFrame(appX, appY, appW, appH, "Pulse — Release Board"),
        txt(appX + 30, appY + 56, "Sprint 14 Board", 22, C.ink, { bold: true }),
        // Segmented tab pill on right
        box(appX + 514, appY + 54, 200, 32, C.card, { radius: 8, border: C.border, borderWidth: 1 }),
        box(appX + 614, appY + 57, 97, 26, C.cardHi, { radius: 6, border: C.borderHi, borderWidth: 1 }),
        txt(appX + 544, appY + 63, "Queue", 12, C.muted, { bold: true }),
        txt(appX + 644, appY + 63, "Board", 12, C.ink, { bold: true }),
      );

      // Timeline:
      // 0..700ms: Agent glides onto "Metal 120Hz Compositor" card
      // 700..900ms: Press & tactile lift!
      // 900..2650ms: Silky curved minimum-jerk drag across Ready -> Shipped!
      // 2650..4800ms: Drops into Shipped, OKLab indigo -> emerald morph, settles cleanly!
      const approachTau = clamp(tMs / 700, 0, 1);
      const liftMs = Math.max(0, tMs - 700);
      const dragging = tMs >= 700 && tMs < 2650;
      const dragTau = clamp((tMs - 900) / 1750, 0, 1);
      const dropped = tMs >= 2650;
      const dropMs = Math.max(0, tMs - 2650);

      // Source column closes gap once dragged away; Shipped column parts smoothly when card enters!
      const leftGapClose = tMs >= 1050 ? spring(0, -(cardH + cardGap), tMs - 1050, 380, 30) : 0;
      const rightPartOpen = tMs >= 1850 ? spring(0, cardH + cardGap, tMs - 1850, 380, 28) : 0;

      // Render 3 columns
      const colDefs = [
        { title: "IN REVIEW", color: C.indigo, count: dropped ? 1 : 2 },
        { title: "READY", color: C.amber, count: 2 },
        { title: "SHIPPED", color: C.emerald, count: dropped ? 3 : 2 },
      ];
      for (let i = 0; i < 3; i++) {
        const cd = colDefs[i]!;
        const x = colX(i);
        const dropHighlight = i === 2 && dragging && dragTau > 0.55;
        shapes.push(
          box(x, colTop, colW, 452, dropHighlight ? 0x10221c : 0x131317, {
            radius: 12,
            border: dropHighlight ? C.emerald : C.border,
            borderWidth: dropHighlight ? 1.5 : 1,
          }),
          dot(x + 18, colTop + 21, 4, cd.color),
          txt(x + 30, colTop + 14, `${cd.title}  ·  ${cd.count}`, 11, C.muted, { bold: true, mono: true }),
        );
      }

      // Drop-slot outline in Shipped when hovering over it
      if (dragging && dragTau > 0.55) {
        const slotA = ease(clamp((dragTau - 0.55) / 0.25, 0, 1), "out");
        shapes.push(
          box(dragEndPos.x, dragEndPos.y, cardW, cardH, C.emeraldDeep, {
            radius: 10,
            border: C.emerald,
            borderWidth: 1.5,
            alpha: 0.45 * slotA,
          }),
        );
      }

      // Stationary / spring-parting cards
      const drawBoardCard = (x: number, y: number, title: string, sub: string, tag: string, tagCol: number) => {
        shapes.push(
          box(x, y, cardW, cardH, C.card, { radius: 10, border: C.border, borderWidth: 1 }),
          txt(x + 14, y + 14, title, 13, C.ink, { bold: true }),
          txt(x + 14, y + 36, sub, 11, C.muted),
          ...pill(x + 14, y + 60, 80, 22, tag, tagCol, C.panel),
        );
      };

      // Col 0 remaining card slides up cleanly
      drawBoardCard(colX(0) + 12, colTop + 44 + (cardH + cardGap) + leftGapClose, "VoiceOver A11y", "macOS native tree", "In Review", C.indigo);
      // Col 1 cards
      drawBoardCard(colX(1) + 12, colTop + 44, "Delta Updater", "Signed binary diff", "Ready", C.amber);
      drawBoardCard(colX(1) + 12, colTop + 44 + (cardH + cardGap), "Eg-Walker CRDT", "Offline rich text", "Ready", C.amber);
      // Col 2 cards smoothly part downward when hero card approaches!
      drawBoardCard(colX(2) + 12, colTop + 44 + rightPartOpen, "OKLCH Tokens", "WCAG AA ink lock", "Shipped", C.emerald);
      drawBoardCard(colX(2) + 12, colTop + 44 + (cardH + cardGap) + rightPartOpen, "SQLite WAL Sync", "Zero-flicker rebase", "Shipped", C.emerald);

      // --- HERO FLOATING DRAGGED CARD ("Metal 120Hz Compositor") ---
      const sDrag = minimumJerk(dragTau);
      const arcLift = Math.sin(sDrag * Math.PI) * 58;
      const liftElev = dragging ? spring(0, 8, liftMs, 500, 34) : dropped ? spring(8, 0, dropMs, 420, 26) : 0;
      const heroX = dropped ? spring(dragEndPos.x, dragEndPos.x, dropMs, 420, 26) : lerp(dragStartPos.x, dragEndPos.x, sDrag);
      const heroY = dropped
        ? spring(dragEndPos.y - 6, dragEndPos.y, dropMs, 420, 26)
        : lerp(dragStartPos.y, dragEndPos.y, sDrag) - arcLift - liftElev;

      const statusT = dropped ? clamp(dropMs / 360, 0, 1) : 0;
      const heroAccent = lerpColor(C.indigo, C.emerald, statusT);
      const heroBorder = dragging ? C.violet : lerpColor(C.borderHi, C.emerald, statusT);

      // Soft elevated drop shadow under lifted card
      if (liftElev > 0.5 || arcLift > 1) {
        shapes.push(
          box(heroX + 6, heroY + 12 + liftElev, cardW, cardH, 0x000000, { radius: 12, alpha: 0.45 }),
        );
      }
      shapes.push(
        box(heroX, heroY, cardW, cardH, dragging ? 0x231d36 : C.cardHi, {
          radius: 10,
          border: heroBorder,
          borderWidth: dragging || dropped ? 2 : 1,
        }),
        txt(heroX + 14, heroY + 14, "Metal 120Hz", 13, C.ink, { bold: true }),
        txt(heroX + 14, heroY + 36, "Zero-copy batches", 11, C.muted),
        ...pill(heroX + 14, heroY + 60, dropped ? 88 : 84, 22, dropped ? "✓ Shipped" : "In Review", heroAccent, C.panel, heroAccent),
      );

      // Cursor position
      let curPt: { x: number; y: number };
      if (tMs < 700) {
        const s = minimumJerk(approachTau);
        curPt = {
          x: lerp(approachStart.x, dragStartPos.x + grabOffset.x, s),
          y: lerp(approachStart.y, dragStartPos.y + grabOffset.y, s) - Math.sin(s * Math.PI) * 24,
        };
        trail.push(curPt);
        if (trail.length > 10) trail.shift();
      } else if (dragging) {
        curPt = { x: heroX + grabOffset.x, y: heroY + grabOffset.y };
        if (dragTau > 0.02 && dragTau < 0.98) {
          trail.push(curPt);
          if (trail.length > 14) trail.shift();
        } else {
          trail.length = 0;
        }
      } else {
        curPt = { x: dragEndPos.x + grabOffset.x, y: dragEndPos.y + grabOffset.y };
        trail.length = 0;
      }

      shapes.push(...agentCursorShapes(curPt.x, curPt.y, { trail, pressed: dragging, label: "Doomed Agent" }));

      const fadeOut = f > total - 16 ? ease((f - (total - 16)) / 16, "in") : 0;
      shapes.push(...fadeOverlay(Math.max(fadeIn, fadeOut)));
      await emit(shapes);
    }
  }

  // =========================================================================
  // SCENE 6 (0:25.6 – 0:28.4 · 168 frames): HERO END CARD
  // =========================================================================
  {
    const total = 168;
    for (let f = 0; f < total; f++) {
      const tMs = (f / FPS) * 1000;
      const shapes: Shape[] = [];
      const a = ease(clamp(tMs / 350, 0, 1), "out");

      shapes.push(box(220, 160, 840, 400, 0x120f1c, { radius: 44, alpha: 0.6 * a }));

      // Brand wordmark
      const yLogo = spring(250, 215, tMs, 380, 28);
      shapes.push(
        txt(520, yLogo, "DOOMED", 54, C.ink, { bold: true, alpha: a }),
        txt(312, yLogo + 80, "Agents that see motion. And move like a human.", 28, C.violet, { bold: true, alpha: a }),
      );

      // Animated spacing-dot wave under tagline
      const waveW = 560;
      const waveX = (W - waveW) / 2;
      const waveY = 415;
      const wavePts: { x: number; y: number }[] = [];
      const nPts = Math.max(2, Math.round(ease(clamp(tMs / 800, 0, 1), "out") * 56));
      for (let i = 0; i <= nPts; i++) {
        const frac = i / 56;
        const val = spring(0, 1, frac * 600, 320, 18);
        wavePts.push({ x: waveX + frac * waveW, y: waveY - val * 36 + 18 });
      }
      const wl = polyline(wavePts, 2.5, C.violet, 0.9 * a);
      if (wl) shapes.push(wl);
      for (let i = 0; i < wavePts.length; i += 4) {
        shapes.push(dot(wavePts[i]!.x, wavePts[i]!.y, 3.5, i === wavePts.length - 1 ? C.emerald : C.cyan, C.white, a));
      }

      // Feature capability pills
      const caps = [
        { label: "Motion X-Ray", col: C.cyan },
        { label: "Perceptual Audits", col: C.rose },
        { label: "Taste Gallery", col: C.amber },
        { label: "Legible Cursor", col: C.violet },
        { label: "120 FPS Native", col: C.emerald },
      ];
      let px = 228;
      const pillA = ease(clamp((tMs - 300) / 350, 0, 1), "out");
      for (const cap of caps) {
        const pw = cap.label.length * 8 + 30;
        shapes.push(...pill(px, 476, pw, 32, cap.label, cap.col, C.card, C.borderHi, pillA));
        px += pw + 12;
      }

      shapes.push(txt(420, 548, "doomed motion  ·  doomed motion-gallery  ·  doomed drive", 14, C.muted, { mono: true, alpha: pillA }));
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
