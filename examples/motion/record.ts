// Renders a 16:9 1080p60 understated 35mm dark-film product video for Doomed's agent motion intelligence:
// matte film-black, bone-white, muted oxblood crimson, fine Kodak 35mm grain, clean full-bleed UI,
// and the iconic winged DOOMED sigil.
//
// Usage: bun examples/motion/record.ts [output.mp4]
import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { clamp, ease, lerp, spring } from "../../packages/doomed/src/ui/motion";
import { evalCubicBezier, minimumJerk, planPointerPath, retargetPointerPath } from "../../packages/doomed/src/ui/motion/pointer";
import { MOTION_PERSONALITIES, type MotionPersonality } from "../../packages/doomed/src/ui/tokens";
import type { Area, Shape } from "../../packages/doomed/src/window";
import { bitmapContext, drawArea, releaseContext } from "../../packages/doomed/src/window/macos/draw";
import { withAutoreleasePool } from "../../packages/doomed/src/window/objc";
import {
  box,
  centeredText,
  cleanCursor,
  darkAppWindow,
  darkFade,
  dot,
  FILM,
  FPS,
  H,
  mono,
  polyline,
  SCALE,
  sigil,
  SUBTLE_FILM_VF,
  subtleFilmTouch,
  tagBadge,
  txt,
  W,
} from "./doomed-ink-kit";

const OUT_PATH = resolve(process.argv[2] ?? resolve(import.meta.dir, "../../docs/media/motion-intelligence.mp4"));

const APP_X = 76;
const APP_Y = 58;
const APP_W = 1128;
const APP_H = 604;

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
      "-vf",
      SUBTLE_FILM_VF,
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-crf",
      "19",
      "-preset",
      "fast",
      "-movflags",
      "+faststart",
      OUT_PATH,
    ],
    { stdin: "pipe", stdout: "ignore", stderr: "pipe" },
  );

  let frameIdx = 0;
  const emit = async (shapes: Shape[], bg = FILM.bg) => {
    withAutoreleasePool(() => {
      drawArea(ctx, [...shapes, ...subtleFilmTouch(frameIdx)], { x: 0, y: 0, width: W, height: H }, bg, SCALE);
    });
    ffmpeg.stdin.write(pixels);
    await ffmpeg.stdin.flush();
    frameIdx++;
  };

  const renderChapter = async (num: string, title: string, sub: string) => {
    const frames = 52;
    for (let f = 0; f < frames; f++) {
      const fadeIn = f < 10 ? 1 - ease(f / 10, "out") : 0;
      const fadeOut = f > frames - 10 ? ease((f - (frames - 10)) / 10, "in") : 0;
      await emit([
        centeredText(num, 266, 13, FILM.oxblood, { bold: true, mono: true }),
        centeredText(title, 296, 38, FILM.boneBright, { bold: true }),
        centeredText(sub, 356, 15, FILM.ash, { bold: false, mono: true }),
        ...darkFade(Math.max(fadeIn, fadeOut)),
      ]);
    }
  };

  // =========================================================================
  // SCENE 1: QUIET 35MM OPENING — SPRING CURVE
  // =========================================================================
  {
    const total = 180;
    for (let f = 0; f < total; f++) {
      const tMs = (f / FPS) * 1000;
      const aLogo = ease(clamp(tMs / 350, 0, 1), "out");
      const aLine = ease(clamp((tMs - 240) / 360, 0, 1), "out");
      const aSub = ease(clamp((tMs - 480) / 360, 0, 1), "out");
      const fadeOut = f > total - 14 ? ease((f - (total - 14)) / 14, "in") : 0;

      const shapes: Shape[] = [
        sigil(Math.round((W - 290) / 2), 114, 290, 116, aLogo * 0.92),
        centeredText("Agents don't just write animations.", 268, 38, FILM.boneBright, { bold: true, alpha: aLine }),
        centeredText("Now they see how motion feels.", 324, 23, FILM.ash, { bold: false, mono: true, alpha: aSub }),
      ];

      const drawFrac = ease(clamp((tMs - 580) / 900, 0, 1), "out");
      const waveX = 320;
      const waveY = 460;
      const waveW = 640;
      const wavePts: { x: number; y: number }[] = [];
      const steps = Math.max(2, Math.round(drawFrac * 60));
      for (let i = 0; i <= steps; i++) {
        const frac = i / 60;
        const val = spring(0, 1, frac * 650, 280, 16);
        wavePts.push({ x: waveX + frac * waveW, y: waveY - val * 54 + 26 });
      }
      shapes.push(box(waveX, waveY - 28, waveW, 1, FILM.border, { alpha: 0.7 * aSub }));
      const wl = polyline(wavePts, 2.4, FILM.boneBright, 0.92 * aSub);
      if (wl) shapes.push(wl);
      for (let i = 0; i < wavePts.length; i += 4) {
        const p = wavePts[i]!;
        shapes.push(dot(p.x, p.y, i === wavePts.length - 1 ? 4.8 : 3.2, i === wavePts.length - 1 ? FILM.oxblood : FILM.bg, FILM.boneBright, aSub, 1.4));
      }

      shapes.push(...darkFade(fadeOut));
      await emit(shapes);
    }
  }

  // =========================================================================
  // SCENE 2: 01 — MOTION X-RAY (BEFORE vs. AFTER)
  // =========================================================================
  await renderChapter("01", "Motion X-Ray.", "One static composite lets any agent spot chaos, bounce, and collisions.");
  {
    const total = 396;
    const CARDS = [
      { id: "Deploy API v4", tag: "Ready" },
      { id: "Metal 120Hz", tag: "GPU" },
      { id: "Zero-Copy Sync", tag: "Core" },
      { id: "OAuth Passkeys", tag: "Auth" },
      { id: "Edge Caching", tag: "Perf" },
      { id: "VoiceOver Tree", tag: "A11y" },
    ];
    const CHAOS_DEST = [4, 2, 5, 1, 3, 0];
    const slotPos = (ox: number, oy: number, idx: number, cardW: number, cardH: number, gap: number) => ({
      x: ox + (idx % 3) * (cardW + gap),
      y: oy + Math.floor(idx / 3) * (cardH + gap),
    });

    for (let f = 0; f < total; f++) {
      const tMs = (f / FPS) * 1000;
      const fadeIn = f < 10 ? 1 - ease(f / 10, "out") : 0;
      const fadeOut = f > total - 10 ? ease((f - (total - 10)) / 10, "in") : 0;

      const leftX = 52;
      const rightX = 656;
      const boardY = 72;
      const boardW = 572;
      const boardH = 576;
      const cardW = 166;
      const cardH = 86;
      const gap = 14;
      const gridOx = 22;
      const gridOy = 122;

      const shapes: Shape[] = [
        ...darkAppWindow(leftX, boardY, boardW, boardH, "Without Motion Vision", "blind", FILM.oxblood),
        ...darkAppWindow(rightX, boardY, boardW, boardH, "With Motion X-Ray", "verified", FILM.boneBright),
        ...tagBadge(leftX + 22, boardY + 52, "BEFORE · BLIND MOTION", { fg: FILM.oxblood, bg: FILM.oxbloodSoft, border: FILM.oxbloodLine, height: 26, size: 10.5 }),
        ...tagBadge(rightX + 22, boardY + 52, "AFTER · AGENT REFINED", { fg: FILM.black, bg: FILM.boneBright, border: FILM.boneBright, height: 26, size: 10.5 }),
      ];

      const animMs = Math.max(0, tMs - 550);
      const scanFrac = ease(clamp((tMs - 2550) / 950, 0, 1), "inOut");
      const xrayOn = tMs >= 2550;

      const leftGridX = leftX + gridOx;
      const leftGridY = boardY + gridOy;
      const leftPaths: { samples: { x: number; y: number }[] }[] = [];
      for (let i = 0; i < 6; i++) {
        const card = CARDS[i]!;
        const from = slotPos(leftGridX, leftGridY, i, cardW, cardH, gap);
        const to = slotPos(leftGridX, leftGridY, CHAOS_DEST[i]!, cardW, cardH, gap);
        const px = animMs > 0 ? spring(from.x, to.x, animMs, 260, 12) : from.x;
        const py = animMs > 0 ? spring(from.y, to.y, animMs, 260, 12) : from.y;
        shapes.push(
          box(px, py, cardW, cardH, FILM.card, { radius: 4, border: FILM.borderHi, borderWidth: 1 }),
          txt(px + 12, py + 15, card.id, 13, FILM.bone, { bold: true }),
          ...tagBadge(px + 12, py + 48, card.tag, { fg: FILM.ash, bg: FILM.panel, border: FILM.border, height: 20, size: 10 }),
        );
        const samples: { x: number; y: number }[] = [];
        for (let st = 0; st <= 640; st += 32) {
          samples.push({ x: spring(from.x, to.x, st, 260, 12) + cardW / 2, y: spring(from.y, to.y, st, 260, 12) + cardH / 2 });
        }
        leftPaths.push({ samples });
      }

      const jellyY = animMs > 160 ? spring(boardY + boardH - 20, boardY + 392, animMs - 160, 420, 4.0) : boardY + boardH + 20;
      const leftClip: Area = { x: leftX + 2, y: boardY + 40, width: boardW - 4, height: boardH - 42 };
      if (animMs > 160) {
        shapes.push(
          box(leftX + 22, jellyY, boardW - 44, 62, FILM.oxbloodSoft, { radius: 4, border: FILM.oxblood, borderWidth: 1.4, clip: leftClip }),
          txt(leftX + 38, jellyY + 12, "Release v4.2 Published", 14, FILM.boneBright, { bold: true, clip: leftClip }),
          mono(leftX + 38, jellyY + 36, "Jelly spring: 73% overshoot ringing", 11, FILM.oxblood, { bold: true, clip: leftClip }),
        );
      }

      const rightGridX = rightX + gridOx;
      const rightGridY = boardY + gridOy;
      const bannerH = animMs > 0 ? spring(0, 62, animMs, 420, 32) : 0;
      const bannerA = animMs > 0 ? clamp(animMs / 180, 0, 1) : 0;
      if (bannerH > 2) {
        shapes.push(
          box(rightX + 22, rightGridY, boardW - 44, bannerH, FILM.cardHi, { radius: 4, border: FILM.bone, borderWidth: 1.2, alpha: bannerA }),
          txt(rightX + 38, rightGridY + 12, "Release v4.2 Ready — Priority Promoted", 13.5, FILM.boneBright, { bold: true, alpha: bannerA }),
          txt(rightX + 38, rightGridY + 35, "All 6 cards glide down in one unified group", 11.5, FILM.ash, { alpha: bannerA }),
        );
      }
      const shiftY = animMs > 0 ? spring(0, 76, animMs, 420, 32) : 0;
      const rightPaths: { samples: { x: number; y: number }[] }[] = [];
      for (let i = 0; i < 6; i++) {
        const card = CARDS[i]!;
        const p = slotPos(rightGridX, rightGridY + shiftY, i, cardW, cardH, gap);
        shapes.push(
          box(p.x, p.y, cardW, cardH, FILM.card, { radius: 4, border: FILM.border, borderWidth: 1 }),
          txt(p.x + 12, p.y + 15, card.id, 13, FILM.bone, { bold: true }),
          ...tagBadge(p.x + 12, p.y + 48, card.tag, { fg: FILM.bone, bg: FILM.panel, border: FILM.borderHi, height: 20, size: 10 }),
        );
        const samples: { x: number; y: number }[] = [];
        for (let st = 0; st <= 360; st += 28) {
          const sy = spring(0, 76, st, 420, 32);
          const base = slotPos(rightGridX, rightGridY, i, cardW, cardH, gap);
          samples.push({ x: base.x + cardW / 2, y: base.y + sy + cardH / 2 });
        }
        rightPaths.push({ samples });
      }

      if (xrayOn) {
        const scanY = boardY + 42 + scanFrac * (boardH - 56);
        const revealedClipL: Area = { x: leftX + 2, y: boardY + 40, width: boardW - 4, height: Math.max(1, scanY - (boardY + 40)) };
        const revealedClipR: Area = { x: rightX + 2, y: boardY + 40, width: boardW - 4, height: Math.max(1, scanY - (boardY + 40)) };

        for (const lp of leftPaths) {
          const pl = polyline(lp.samples, 2, FILM.oxblood, 0.85, revealedClipL);
          if (pl) shapes.push(pl);
          for (let k = 0; k < lp.samples.length; k += 2) {
            const sp = lp.samples[k]!;
            if (sp.y <= scanY) shapes.push(dot(sp.x, sp.y, 3, FILM.oxblood, FILM.bone, 0.9, 1));
          }
        }
        const crosses = [
          { x: leftGridX + cardW + gap + cardW * 0.25, y: leftGridY + cardH + gap * 0.5 },
          { x: leftGridX + cardW * 2 + gap * 1.5, y: leftGridY + cardH + gap * 0.5 },
        ];
        for (const cr of crosses) {
          if (cr.y <= scanY) {
            shapes.push(
              dot(cr.x, cr.y, 13, FILM.oxbloodSoft, FILM.oxblood, 0.9, 1.8),
              mono(cr.x - 4.5, cr.y - 8, "×", 14, FILM.boneBright, { bold: true }),
            );
          }
        }
        for (let st = 0; st <= 900; st += 30) {
          const ty = spring(boardY + boardH - 20, boardY + 392, st, 420, 4.0) + 31;
          if (ty <= scanY) shapes.push(dot(leftX + boardW - 46, ty, 3.4, ty < boardY + 415 ? FILM.oxblood : FILM.bone, FILM.black, 0.95, 1));
        }

        for (const rp of rightPaths) {
          const pl = polyline(rp.samples, 2, FILM.boneBright, 0.8, revealedClipR);
          if (pl) shapes.push(pl);
          for (const sp of rp.samples) {
            if (sp.y <= scanY) shapes.push(dot(sp.x, sp.y, 3, FILM.bg, FILM.boneBright, 0.95, 1.4));
          }
        }

        if (scanFrac < 0.99) {
          shapes.push(
            box(leftX + 4, scanY - 1, boardW - 8, 2, FILM.oxblood, { alpha: 0.85 }),
            box(rightX + 4, scanY - 1, boardW - 8, 2, FILM.boneBright, { alpha: 0.85 }),
          );
        }

        const verdictA = ease(clamp((tMs - 3350) / 260, 0, 1), "out");
        if (verdictA > 0.02) {
          shapes.push(
            box(leftX + 22, boardY + boardH - 58, boardW - 44, 40, FILM.oxbloodSoft, { radius: 4, border: FILM.oxbloodLine, borderWidth: 1.4, alpha: verdictA }),
            mono(leftX + 36, boardY + boardH - 45, "✗  2 collisions · 1.46 bits chaos · 73% bounce", 12, FILM.boneBright, { bold: true, alpha: verdictA }),
            box(rightX + 22, boardY + boardH - 58, boardW - 44, 40, FILM.cardHi, { radius: 4, border: FILM.bone, borderWidth: 1.4, alpha: verdictA }),
            mono(rightX + 36, boardY + boardH - 45, "✓  0 collisions · 0.00 entropy · 4% settle", 12, FILM.boneBright, { bold: true, alpha: verdictA }),
          );
        }
      }

      shapes.push(...darkFade(Math.max(fadeIn, fadeOut)));
      await emit(shapes);
    }
  }

  // =========================================================================
  // SCENE 3: 02 — TASTE GALLERY
  // =========================================================================
  await renderChapter("02", "Taste Gallery.", "Four physical personalities side by side. Zero magic numbers.");
  {
    const total = 288;
    const PRESETS: { name: MotionPersonality; label: string; sub: string; stats: string }[] = [
      { name: "crisp", label: "Crisp", sub: "0% bounce · Utility speed", stats: "190ms · 0% bounce" },
      { name: "balanced", label: "Balanced", sub: "Tactile spring · Default", stats: "320ms · 5% bounce" },
      { name: "expressive", label: "Expressive", sub: "Playful overshoot", stats: "530ms · 18% bounce" },
      { name: "reduced", label: "Reduced", sub: "WCAG 2.3.3 · Cross-fade", stats: "220ms · 0px travel" },
    ];

    for (let f = 0; f < total; f++) {
      const tMs = (f / FPS) * 1000;
      const fadeIn = f < 10 ? 1 - ease(f / 10, "out") : 0;
      const fadeOut = f > total - 10 ? ease((f - (total - 10)) / 10, "in") : 0;
      const shapes: Shape[] = [];
      const cycle1 = tMs >= 350 && tMs < 2450;
      const cycle2 = tMs >= 2450;
      const elapsed = cycle2 ? tMs - 2450 : cycle1 ? tMs - 350 : 0;
      const activeLock = tMs >= 3000;

      const colW = 282;
      const colGap = 18;
      const startX = 48;
      const colY = 78;
      const colH = 566;

      for (let i = 0; i < 4; i++) {
        const p = PRESETS[i]!;
        const sp = MOTION_PERSONALITIES[p.name].spring.spatial;
        const cx = startX + i * (colW + colGap);
        const isSelected = activeLock && p.name === "balanced";

        shapes.push(
          box(cx, colY, colW, colH, isSelected ? FILM.cardHi : FILM.panel, {
            radius: 5,
            border: isSelected ? FILM.oxblood : FILM.border,
            borderWidth: isSelected ? 1.8 : 1,
          }),
          txt(cx + 18, colY + 20, p.label, 21, FILM.boneBright, { bold: true }),
          txt(cx + 18, colY + 50, p.sub, 12, FILM.ash),
          ...tagBadge(cx + 18, colY + 78, p.stats, {
            fg: isSelected ? FILM.boneBright : FILM.ash,
            bg: isSelected ? FILM.oxbloodSoft : FILM.card,
            border: isSelected ? FILM.oxbloodLine : FILM.border,
            height: 23,
            size: 10.5,
          }),
        );

        if (isSelected) {
          const badgeA = ease(clamp((tMs - 3000) / 220, 0, 1), "out");
          shapes.push(...tagBadge(cx + colW - 102, colY + 20, "✓ Selected", { fg: FILM.black, bg: FILM.boneBright, border: FILM.boneBright, height: 23, size: 10, alpha: badgeA }));
        }

        const gx = cx + 18;
        const gy = colY + 120;
        const gw = colW - 36;
        const gh = 82;
        const targetLineY = gy + gh - 14 - (1 / 1.35) * (gh - 24);
        const curveFg = isSelected ? FILM.oxblood : FILM.bone;
        shapes.push(
          box(gx, gy, gw, gh, 0x0b0b0d, { radius: 4, border: FILM.border, borderWidth: 1 }),
          box(gx + 6, targetLineY, gw - 12, 1, FILM.borderHi, { alpha: 0.6 }),
        );
        if (p.name !== "reduced") {
          const curvePts: { x: number; y: number }[] = [];
          const drawMs = Math.min(700, elapsed);
          for (let ms = 0; ms <= drawMs; ms += 14) {
            const val = spring(0, 1, ms, sp.stiffness, sp.damping);
            curvePts.push({ x: gx + 8 + (ms / 700) * (gw - 16), y: gy + gh - 14 - clamp(val / 1.35, 0, 1.05) * (gh - 24) });
          }
          const cl = polyline(curvePts, 2.4, curveFg, 0.95);
          if (cl) shapes.push(cl);
          const tip = curvePts.at(-1);
          if (tip) shapes.push(dot(tip.x, tip.y, 3.8, FILM.bg, curveFg, 1, 1.5));
        } else {
          const aProg = clamp(elapsed / 220, 0, 1);
          shapes.push(
            box(gx + 10, gy + gh / 2 - 2, (gw - 20) * aProg, 3, FILM.ash),
            mono(gx + 12, gy + 12, "opacity fade · 0px", 10, FILM.ash),
          );
        }

        const stageY = colY + 218;
        const stageH = 326;
        shapes.push(box(cx + 18, stageY, colW - 36, stageH, 0x0b0b0d, { radius: 4, border: FILM.border, borderWidth: 1 }));

        const topPos = stageY + 20;
        const botPos = stageY + 196;
        let cardY = topPos;
        let cardAlpha = 1;
        if (p.name === "reduced") {
          cardY = cycle1 ? botPos : topPos;
          cardAlpha = cycle1 || cycle2 ? clamp(elapsed / 220, 0.15, 1) : 1;
        } else if (cycle1) {
          cardY = spring(topPos, botPos, elapsed, sp.stiffness, sp.damping);
        } else if (cycle2) {
          cardY = spring(botPos, topPos, elapsed, sp.stiffness, sp.damping);
        }

        if (p.name !== "reduced" && (cycle1 || cycle2) && elapsed > 0 && elapsed < 750) {
          for (let back = 1; back <= 5; back++) {
            const bt = Math.max(0, elapsed - back * 28);
            const by = cycle1 ? spring(topPos, botPos, bt, sp.stiffness, sp.damping) : spring(botPos, topPos, bt, sp.stiffness, sp.damping);
            shapes.push(dot(cx + colW / 2, by + 44, 3, curveFg, undefined, 0.65 - back * 0.1));
          }
        }

        shapes.push(
          box(cx + 30, cardY, colW - 60, 96, FILM.card, { radius: 4, border: curveFg, borderWidth: 1.4, alpha: cardAlpha }),
          txt(cx + 44, cardY + 16, "Deploy Ready", 14, FILM.boneBright, { bold: true, alpha: cardAlpha }),
          txt(cx + 44, cardY + 41, "v4.2 · Apple Silicon", 11.5, FILM.ash, { alpha: cardAlpha }),
          mono(cx + 44, cardY + 65, p.name === "reduced" ? "zero spatial motion" : `k=${sp.stiffness}  c=${sp.damping}`, 10.5, curveFg, {
            bold: true,
            alpha: cardAlpha,
          }),
        );
      }

      shapes.push(...darkFade(Math.max(fadeIn, fadeOut)));
      await emit(shapes);
    }
  }

  // =========================================================================
  // SCENE 4: 03 — LEGIBLE AGENT CURSOR (SDF AVOIDANCE + MID-FLIGHT INTERCEPTION)
  // =========================================================================
  await renderChapter("03", "Legible cursor physics.", "Curves around danger. Tracks moving targets mid-flight.");
  {
    const total = 348;
    const draftBox: Area = { x: APP_X + 28, y: APP_Y + 114, width: 136, height: 40 };
    const deleteBox: Area = { x: APP_X + 464, y: APP_Y + 114, width: 184, height: 40 };
    const shipBox: Area = { x: APP_X + APP_W - 196, y: APP_Y + 114, width: 168, height: 40 };
    const prBaseY = APP_Y + 206;
    const approveBtnBase: Area = { x: APP_X + APP_W - 224, y: prBaseY + 20, width: 184, height: 38 };

    const draftCenter = { x: draftBox.x + draftBox.width / 2, y: draftBox.y + draftBox.height / 2 };
    const shipCenter = { x: shipBox.x + shipBox.width / 2, y: shipBox.y + shipBox.height / 2 };

    const safePath = planPointerPath(draftCenter, shipCenter, [deleteBox], { width: W, height: H }, shipBox.width, 1.6);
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
      const fadeIn = f < 10 ? 1 - ease(f / 10, "out") : 0;
      const fadeOut = f > total - 10 ? ease((f - (total - 10)) / 10, "in") : 0;

      const shapes: Shape[] = [
        ...darkAppWindow(APP_X, APP_Y, APP_W, APP_H, "Release Workspace", "120 fps"),
        txt(APP_X + 28, APP_Y + 54, "Release v4.2", 20, FILM.boneBright, { bold: true }),
        txt(APP_X + 28, APP_Y + 81, "Fitts's Law · Minimum-jerk velocity · SDF obstacle clearance", 12, FILM.ash),
        box(APP_X + 28, APP_Y + 102, APP_W - 56, 1, FILM.border),
      ];

      const naiveActive = tMs >= 120 && tMs < 1000;
      const naiveTau = clamp((tMs - 120) / 680, 0, 1);
      const naivePt = { x: lerp(draftCenter.x, shipCenter.x, naiveTau), y: lerp(draftCenter.y, shipCenter.y, naiveTau) };
      const dangerMisfired = naiveActive && naivePt.x >= deleteBox.x && naivePt.x <= deleteBox.x + deleteBox.width;

      const safeActive = tMs >= 1100 && tMs < 2750;
      const safeTau = clamp((tMs - 1100) / 1100, 0, 1);
      const shipClicked = tMs >= 2250;

      const ciMs = Math.max(0, tMs - 3350);
      const ciShift = ciMs > 0 ? spring(0, 78, ciMs, 420, 30) : 0;
      const ciAlpha = ciMs > 0 ? clamp(ciMs / 180, 0, 1) : 0;

      const interceptActive = tMs >= 2750;
      const interceptTau = clamp((tMs - 2750) / 1450, 0, 1);
      const merged = tMs >= 4300;

      const liveApproveBox: Area = { ...approveBtnBase, y: approveBtnBase.y + ciShift };
      const liveApproveCenter = { x: liveApproveBox.x + liveApproveBox.width / 2, y: liveApproveBox.y + liveApproveBox.height / 2 };

      shapes.push(
        box(draftBox.x, draftBox.y, draftBox.width, draftBox.height, FILM.card, { radius: 4, border: FILM.borderHi, borderWidth: 1 }),
        txt(draftBox.x + 48, draftBox.y + 12, "Draft", 13, FILM.bone, { bold: true }),

        box(deleteBox.x, deleteBox.y, deleteBox.width, deleteBox.height, dangerMisfired ? FILM.oxblood : FILM.oxbloodSoft, {
          radius: 4,
          border: FILM.oxblood,
          borderWidth: dangerMisfired ? 1.8 : 1.2,
        }),
        txt(deleteBox.x + 40, deleteBox.y + 12, "Delete Staging", 13, FILM.boneBright, { bold: true }),

        box(shipBox.x, shipBox.y, shipBox.width, shipBox.height, shipClicked ? FILM.boneBright : FILM.cardHi, {
          radius: 4,
          border: FILM.bone,
          borderWidth: 1.4,
        }),
        txt(shipBox.x + (shipClicked ? 44 : 50), shipBox.y + 12, shipClicked ? "✓ Queued" : "Ship v4.2", 13, shipClicked ? FILM.black : FILM.boneBright, { bold: true }),
      );

      if (naiveActive && naiveTau > 0.35) {
        shapes.push(...tagBadge(deleteBox.x - 2, deleteBox.y + 50, "✗ naive line misfired", { fg: FILM.boneBright, bg: FILM.oxbloodSoft, border: FILM.oxblood, height: 23, size: 10.5 }));
      }

      if (ciShift > 2) {
        shapes.push(
          box(APP_X + 28, prBaseY, APP_W - 56, Math.min(62, ciShift - 6), FILM.cardHi, { radius: 4, border: FILM.bone, borderWidth: 1.2, alpha: ciAlpha }),
          txt(APP_X + 48, prBaseY + 12, "✓ CI Passed — all 14 checks green on main", 13.5, FILM.boneBright, { bold: true, alpha: ciAlpha }),
          txt(APP_X + 48, prBaseY + 34, "Layout shifted +78px mid-flight while Agent Cursor was en route", 11.5, FILM.ash, { alpha: ciAlpha }),
        );
      }

      const prRows = [
        { num: "#42", title: "120 FPS Post-Layout Spring Compositor", meta: "zack · +412 -38 · Approved", primary: true },
        { num: "#41", title: "Zero-Copy Metal Instanced Batching", meta: "maya · +289 -14 · Ready", primary: false },
        { num: "#40", title: "Adaptive Contrast Tokens", meta: "alex · +164 -22 · Ready", primary: false },
      ];
      for (let i = 0; i < prRows.length; i++) {
        const pr = prRows[i]!;
        const ry = prBaseY + ciShift + i * 96;
        shapes.push(
          box(APP_X + 28, ry, APP_W - 56, 82, FILM.card, { radius: 4, border: pr.primary && merged ? FILM.bone : FILM.border, borderWidth: pr.primary && merged ? 1.5 : 1 }),
          txt(APP_X + 48, ry + 16, `${pr.num}  ${pr.title}`, 15, FILM.boneBright, { bold: true }),
          txt(APP_X + 48, ry + 45, pr.meta, 12, FILM.ash),
        );
        if (pr.primary) {
          shapes.push(
            box(liveApproveBox.x, liveApproveBox.y, liveApproveBox.width, liveApproveBox.height, merged ? FILM.boneBright : FILM.cardHi, {
              radius: 4,
              border: FILM.bone,
              borderWidth: 1.4,
            }),
            txt(liveApproveBox.x + (merged ? 54 : 34), liveApproveBox.y + 11, merged ? "✓ Merged" : "Approve & Merge", 13, merged ? FILM.black : FILM.boneBright, { bold: true }),
          );
        } else {
          shapes.push(...tagBadge(APP_X + APP_W - 140, ry + 26, "Review", { fg: FILM.ash, bg: FILM.panel, border: FILM.borderHi, height: 26, size: 10.5 }));
        }
      }

      if (naiveActive) {
        const ln = polyline([draftCenter, naivePt], 2, FILM.oxblood, 0.8);
        if (ln) shapes.push(ln);
        shapes.push(...cleanCursor(naivePt.x, naivePt.y, { kind: "human", label: "Naive bot" }));
      } else if (safeActive) {
        const arcPts: { x: number; y: number }[] = [];
        for (let k = 0; k <= 28; k++) arcPts.push(evalCubicBezier(safePath.start, safePath.cp1, safePath.cp2, safePath.end, k / 28));
        for (let k = 0; k < 28; k += 2) {
          const seg = polyline([arcPts[k]!, arcPts[k + 1]!], 1.6, FILM.oxblood, 0.55);
          if (seg) shapes.push(seg);
        }
        const cur = evalCubicBezier(safePath.start, safePath.cp1, safePath.cp2, safePath.end, minimumJerk(safeTau));
        if (safeTau < 1) {
          trail.push(cur);
          if (trail.length > 14) trail.shift();
        } else {
          trail.length = 0;
        }
        const pressed = tMs >= 2200 && tMs <= 2380;
        shapes.push(...cleanCursor(cur.x, cur.y, { kind: "agent", label: "Agent", trail, pressed }));
        if (safeTau > 0.35 && safeTau < 0.98) {
          shapes.push(...tagBadge(deleteBox.x + 12, deleteBox.y + 50, "✓ 0 hover misfires", { fg: FILM.black, bg: FILM.boneBright, border: FILM.boneBright, height: 23, size: 10.5 }));
        }
      } else if (interceptActive) {
        interceptPath = retargetPointerPath(interceptPath, liveApproveCenter);
        if (interceptTau < 0.98) {
          for (let k = 0; k < 28; k += 2) {
            const p0 = evalCubicBezier(interceptPath.start, interceptPath.cp1, interceptPath.cp2, interceptPath.end, k / 28);
            const p1 = evalCubicBezier(interceptPath.start, interceptPath.cp1, interceptPath.cp2, interceptPath.end, (k + 1) / 28);
            const seg = polyline([p0, p1], 1.6, FILM.oxblood, 0.5);
            if (seg) shapes.push(seg);
          }
        }
        const cur = evalCubicBezier(interceptPath.start, interceptPath.cp1, interceptPath.cp2, interceptPath.end, minimumJerk(interceptTau));
        if (interceptTau < 1) {
          trail.push(cur);
          if (trail.length > 14) trail.shift();
        } else {
          trail.length = 0;
        }
        const pressed = tMs >= 4250 && tMs <= 4420;
        shapes.push(...cleanCursor(cur.x, cur.y, { kind: "agent", label: "Agent", trail, pressed }));
      }

      shapes.push(...darkFade(Math.max(fadeIn, fadeOut)));
      await emit(shapes);
    }
  }

  // =========================================================================
  // SCENE 5: QUIET, HEAVY END CARD — WINGED DOOMED SIGIL ON 35MM FILM
  // =========================================================================
  {
    const total = 192;
    for (let f = 0; f < total; f++) {
      const tMs = (f / FPS) * 1000;
      const aLogo = ease(clamp(tMs / 420, 0, 1), "out");
      const aTag = ease(clamp((tMs - 260) / 380, 0, 1), "out");
      const aCmd = ease(clamp((tMs - 500) / 380, 0, 1), "out");
      const fadeOut = f > total - 18 ? ease((f - (total - 18)) / 18, "in") : 0;

      await emit([
        sigil(190, 96, 900, 360, aLogo),
        centeredText("Agents that see motion. And move like a human.", 492, 24, FILM.boneBright, { bold: true, alpha: aTag }),
        centeredText("doomed motion  ·  doomed motion-gallery  ·  doomed drive", 554, 14, FILM.ash, { bold: false, mono: true, alpha: aCmd }),
        ...darkFade(fadeOut),
      ]);
    }
  }

  ffmpeg.stdin.end();
  const [exitCode, stderr] = await Promise.all([ffmpeg.exited, new Response(ffmpeg.stderr).text()]);
  releaseContext(ctx);
  if (exitCode !== 0) throw new Error(`ffmpeg failed (code ${exitCode}):\n${stderr}`);
  console.log(`Rendered ${frameIdx} frames (${(frameIdx / FPS).toFixed(1)}s @ ${FPS} FPS, ${pxW}x${pxH}) -> ${OUT_PATH}`);
}

await main();
