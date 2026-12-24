// Renders a 16:9 1080p60 understated 35mm dark-film product video showcasing Human + Agent collaboration
// inside a native Doomed app — matte film-black, bone-white, muted oxblood crimson, fine Kodak 35mm grain,
// clean full-bleed UI, and the iconic winged DOOMED sigil.
//
// Usage: bun examples/motion/record-collab.ts [output.mp4]
import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { clamp, ease, lerp, spring } from "../../packages/doomed/src/ui/motion";
import { evalCubicBezier, minimumJerk, planPointerPath, retargetPointerPath } from "../../packages/doomed/src/ui/motion/pointer";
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
  measureWidth,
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

const OUT_PATH = resolve(process.argv[2] ?? resolve(import.meta.dir, "../../docs/media/human-agent-collab.mp4"));

const APP_X = 76;
const APP_Y = 58;
const APP_W = 1128;
const APP_H = 604;

function windowHeaderStrip(title: string, subtitle: string): Shape[] {
  return [
    txt(APP_X + 28, APP_Y + 54, title, 20, FILM.boneBright, { bold: true }),
    txt(APP_X + 28, APP_Y + 81, subtitle, 12.5, FILM.ash),
    // Subtle co-presence strip
    box(APP_X + APP_W - 238, APP_Y + 56, 210, 28, FILM.card, { radius: 3, border: FILM.border, borderWidth: 1 }),
    dot(APP_X + APP_W - 222, APP_Y + 70, 4, FILM.boneBright),
    mono(APP_X + APP_W - 210, APP_Y + 63, "Zack", 11, FILM.bone, { bold: true }),
    box(APP_X + APP_W - 166, APP_Y + 62, 1, 16, FILM.borderHi),
    dot(APP_X + APP_W - 152, APP_Y + 70, 4, FILM.oxblood),
    mono(APP_X + APP_W - 140, APP_Y + 63, "Agent", 11, FILM.bone, { bold: true }),
    ...tagBadge(APP_X + APP_W - 84, APP_Y + 59, "LIVE", { fg: FILM.boneBright, bg: FILM.oxbloodSoft, border: FILM.oxbloodLine, height: 22, size: 10 }),
    box(APP_X + 28, APP_Y + 104, APP_W - 56, 1, FILM.border),
  ];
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

  /** Quiet, clean A24-style 35mm dark-film chapter card (~0.9s). */
  const renderChapter = async (num: string, title: string, sub: string) => {
    const frames = 54;
    for (let f = 0; f < frames; f++) {
      const fadeIn = f < 10 ? 1 - ease(f / 10, "out") : 0;
      const fadeOut = f > frames - 10 ? ease((f - (frames - 10)) / 10, "in") : 0;
      const shapes: Shape[] = [
        centeredText(num, 266, 13, FILM.oxblood, { bold: true, mono: true }),
        centeredText(title, 296, 38, FILM.boneBright, { bold: true }),
        centeredText(sub, 356, 15, FILM.ash, { bold: false, mono: true }),
        ...darkFade(Math.max(fadeIn, fadeOut)),
      ];
      await emit(shapes);
    }
  };

  // =========================================================================
  // SCENE 1 (0:00 – 0:03.2 · 192 frames): QUIET 35MM OPENING — TWO CURSORS MEET
  // =========================================================================
  {
    const total = 192;
    const hTrail: { x: number; y: number }[] = [];
    const aTrail: { x: number; y: number }[] = [];
    for (let f = 0; f < total; f++) {
      const tMs = (f / FPS) * 1000;
      const aLogo = ease(clamp(tMs / 350, 0, 1), "out");
      const aLine = ease(clamp((tMs - 260) / 360, 0, 1), "out");
      const aSub = ease(clamp((tMs - 520) / 360, 0, 1), "out");
      const fadeOut = f > total - 14 ? ease((f - (total - 14)) / 14, "in") : 0;

      const shapes: Shape[] = [
        sigil(Math.round((W - 290) / 2), 118, 290, 116, aLogo * 0.92),
        centeredText("Not a chatbot in a sidebar.", 274, 40, FILM.boneBright, { bold: true, alpha: aLine }),
        centeredText("A teammate inside the same window.", 332, 24, FILM.ash, { bold: false, mono: true, alpha: aSub }),
      ];

      const moveTau = clamp((tMs - 700) / 1350, 0, 1);
      if (tMs >= 700) {
        const s = minimumJerk(moveTau);
        const hx = lerp(240, 536, s);
        const hy = lerp(520, 444, s) - Math.sin(s * Math.PI) * 52;
        const ax = lerp(1040, 728, s);
        const ay = lerp(520, 444, s) + Math.sin(s * Math.PI) * 46;
        if (moveTau < 0.99) {
          hTrail.push({ x: hx, y: hy });
          aTrail.push({ x: ax, y: ay });
          if (hTrail.length > 14) hTrail.shift();
          if (aTrail.length > 14) aTrail.shift();
        }
        const cA = clamp((tMs - 700) / 220, 0, 1);
        shapes.push(
          ...cleanCursor(hx, hy, { kind: "human", label: "Zack", trail: hTrail, alpha: cA }),
          ...cleanCursor(ax, ay, { kind: "agent", label: "Agent", trail: aTrail, alpha: cA }),
        );
      }

      shapes.push(...darkFade(fadeOut));
      await emit(shapes);
    }
  }

  // =========================================================================
  // SCENE 2: 01 — POINT, DON'T PROMPT (HUMAN LASSOS -> AGENT X-RAYS & FIXES LIVE)
  // =========================================================================
  await renderChapter("01", "Point, don't prompt.", "Circle what feels wrong. Agent X-Rays and fixes it live.");
  {
    const total = 372;
    const hTrail: { x: number; y: number }[] = [];
    const aTrail: { x: number; y: number }[] = [];
    const modules = [
      { name: "Audio Engine", tag: "48 kHz" },
      { name: "Metal Compositor", tag: "120 Hz" },
      { name: "Sync Stream", tag: "SQLite WAL" },
    ];
    const lassoPts: { x: number; y: number }[] = [];
    const lassoCx = APP_X + APP_W / 2;
    const lassoCy = APP_Y + 436;
    const lassoRx = 412;
    const lassoRy = 60;
    const keepBox: Area = { x: APP_X + APP_W - 178, y: APP_Y + 538, width: 150, height: 36 };

    for (let f = 0; f < total; f++) {
      const tMs = (f / FPS) * 1000;
      const fixedMode = tMs >= 3700;
      const kept = tMs >= 5300;
      const fadeIn = f < 10 ? 1 - ease(f / 10, "out") : 0;
      const fadeOut = f > total - 10 ? ease((f - (total - 10)) / 10, "in") : 0;

      const shapes: Shape[] = [
        ...darkAppWindow(APP_X, APP_Y, APP_W, APP_H, "Motion Review", fixedMode ? "balanced · 4%" : "overshoot · 73%", fixedMode ? FILM.bone : FILM.oxblood),
        ...windowHeaderStrip("Live Motion Review", "Circle a transition on screen to inspect and tune its physics in place"),
      ];

      for (let i = 0; i < 3; i++) {
        const m = modules[i]!;
        const cx = APP_X + 28 + i * 362;
        const cy = APP_Y + 124;
        shapes.push(
          box(cx, cy, 344, 76, FILM.card, { radius: 4, border: FILM.border, borderWidth: 1 }),
          txt(cx + 16, cy + 16, m.name, 14, FILM.bone, { bold: true }),
          ...tagBadge(cx + 16, cy + 44, m.tag, { fg: FILM.ash, bg: FILM.panel, border: FILM.border, height: 21, size: 10 }),
        );
      }

      const stageX = APP_X + 28;
      const stageY = APP_Y + 222;
      const stageW = APP_W - 56;
      const stageH = 294;
      const stageClip: Area = { x: stageX + 2, y: stageY + 2, width: stageW - 4, height: stageH - 4 };
      shapes.push(
        box(stageX, stageY, stageW, stageH, 0x0c0c0e, { radius: 4, border: FILM.border, borderWidth: 1 }),
        mono(stageX + 18, stageY + 14, "LIVE PREVIEW", 10.5, FILM.dim, { bold: true }),
      );

      const toastY = !fixedMode
        ? spring(stageY + stageH - 12, stageY + 178, Math.max(0, tMs - 100), 430, 3.9)
        : spring(stageY + stageH - 12, stageY + 178, tMs - 3700, 400, 28);

      shapes.push(
        ...tagBadge(
          stageX + stageW - 244,
          stageY + 10,
          fixedMode ? "preset: balanced (4%)" : "preset: raw jelly (73%)",
          {
            fg: fixedMode ? FILM.boneBright : FILM.oxblood,
            bg: fixedMode ? FILM.cardHi : FILM.oxbloodSoft,
            border: fixedMode ? FILM.borderHi : FILM.oxbloodLine,
            height: 24,
            size: 10.5,
            width: 228,
          },
        ),
        box(stageX + 64, toastY, stageW - 128, 76, fixedMode ? FILM.cardHi : FILM.oxbloodSoft, {
          radius: 4,
          border: fixedMode ? FILM.bone : FILM.oxblood,
          borderWidth: 1.4,
          clip: stageClip,
        }),
        txt(stageX + 88, toastY + 16, "Build Artifact Signed — Ed25519", 15, FILM.boneBright, { bold: true, clip: stageClip }),
        txt(
          stageX + 88,
          toastY + 44,
          fixedMode ? "Balanced spring settle · 320 ms · zero ringing" : "Rubbery spring overshoot ringing past target",
          12,
          fixedMode ? FILM.ash : FILM.oxblood,
          { clip: stageClip },
        ),
      );

      // Zack's hand-drawn lasso
      if (tMs >= 950 && tMs < 4050) {
        const drawFrac = ease(clamp((tMs - 950) / 980, 0, 1), "inOut");
        const ptsNow = Math.max(2, Math.round(drawFrac * 46));
        lassoPts.length = 0;
        for (let i = 0; i <= ptsNow; i++) {
          const ang = -Math.PI * 0.85 + (i / 46) * Math.PI * 2.04;
          const wob = Math.sin(i * 1.1) * 3.5;
          lassoPts.push({ x: lassoCx + Math.cos(ang) * (lassoRx + wob), y: lassoCy + Math.sin(ang) * (lassoRy + wob * 0.45) });
        }
        const lassoA = tMs > 3500 ? 1 - clamp((tMs - 3500) / 450, 0, 1) : 0.85;
        const ln = polyline(lassoPts, 2.2, FILM.bone, lassoA);
        if (ln) shapes.push(ln);
      }

      if (tMs >= 1950 && tMs < 4900) {
        const bA = tMs > 4450 ? 1 - clamp((tMs - 4450) / 400, 0, 1) : ease(clamp((tMs - 1950) / 180, 0, 1), "out");
        shapes.push(
          box(stageX + 64, stageY + 58, 304, 40, FILM.card, { radius: 4, border: FILM.borderHi, borderWidth: 1.2, alpha: bA }),
          mono(stageX + 78, stageY + 71, "Zack: \"too bouncy — calm this\"", 11.5, FILM.bone, { bold: true, alpha: bA }),
        );
      }

      if (tMs >= 2500 && tMs < 4450) {
        const xA = tMs > 4050 ? 1 - clamp((tMs - 4050) / 350, 0, 1) : ease(clamp((tMs - 2500) / 220, 0, 1), "out");
        const scanProg = clamp((tMs - 2500) / 700, 0, 1);
        const scanY = stageY + 40 + scanProg * (stageH - 48);
        if (scanProg < 0.99) {
          shapes.push(
            box(stageX + 4, scanY - 1, stageW - 8, 2, FILM.oxblood, { alpha: 0.85 }),
            box(stageX + 4, scanY - 14, stageW - 8, 14, FILM.oxblood, { alpha: 0.1 }),
          );
        }
        const dotX = stageX + stageW - 92;
        const rail = polyline([{ x: dotX, y: stageY + 110 }, { x: dotX, y: stageY + stageH - 12 }], 1.2, FILM.borderHi, xA);
        if (rail) shapes.push(rail);
        for (let st = 0; st <= 720; st += 28) {
          const dy = fixedMode
            ? spring(stageY + stageH - 12, stageY + 178, st, 400, 28) + 38
            : spring(stageY + stageH - 12, stageY + 178, st, 430, 3.9) + 38;
          if (dy > stageY + 46 && dy < stageY + stageH - 8 && dy <= scanY) {
            const overshoot = !fixedMode && dy < stageY + 208;
            shapes.push(dot(dotX, dy, overshoot ? 4.4 : 3.2, overshoot ? FILM.oxblood : FILM.bone, FILM.black, xA, 1));
          }
        }
        const msg = fixedMode ? "Agent: \"switched to balanced (4%)\"" : "Agent X-Ray: \"73% bounce — fixing\"";
        shapes.push(
          box(stageX + 386, stageY + 58, 336, 40, fixedMode ? FILM.cardHi : FILM.oxbloodSoft, {
            radius: 4,
            border: fixedMode ? FILM.bone : FILM.oxbloodLine,
            borderWidth: 1.2,
            alpha: xA,
          }),
          mono(stageX + 400, stageY + 71, msg, 11.5, FILM.boneBright, { bold: true, alpha: xA }),
        );
      }

      if (fixedMode) {
        const barA = ease(clamp((tMs - 4050) / 220, 0, 1), "out");
        shapes.push(
          mono(
            APP_X + 28,
            APP_Y + 548,
            kept ? "✓ saved to doomed.config.ts (preset: \"balanced\")" : "Agent applied balanced spring preset live:",
            12,
            kept ? FILM.boneBright : FILM.ash,
            { bold: kept, alpha: barA },
          ),
          box(keepBox.x, keepBox.y, keepBox.width, keepBox.height, kept ? FILM.boneBright : FILM.cardHi, {
            radius: 4,
            border: FILM.bone,
            borderWidth: 1.4,
            alpha: barA,
          }),
          mono(keepBox.x + (kept ? 40 : 32), keepBox.y + 10, kept ? "✓ Kept" : "Keep feel", 12.5, kept ? FILM.black : FILM.boneBright, {
            bold: true,
            alpha: barA,
          }),
        );
      }

      let hx = APP_X + 220;
      let hy = APP_Y + 340;
      let hPressed = false;
      if (tMs < 950) {
        const s = minimumJerk(clamp(tMs / 850, 0, 1));
        hx = lerp(APP_X + 160, lassoCx + Math.cos(-Math.PI * 0.85) * lassoRx, s);
        hy = lerp(APP_Y + 240, lassoCy + Math.sin(-Math.PI * 0.85) * lassoRy, s);
      } else if (tMs < 1950) {
        hPressed = true;
        const last = lassoPts.at(-1)!;
        hx = last.x;
        hy = last.y;
      } else if (tMs < 4600) {
        const s = minimumJerk(clamp((tMs - 1950) / 520, 0, 1));
        const from = lassoPts.at(-1) ?? { x: lassoCx - 260, y: lassoCy };
        hx = lerp(from.x, APP_X + 180, s);
        hy = lerp(from.y, APP_Y + 370, s);
      } else {
        const s = minimumJerk(clamp((tMs - 4600) / 680, 0, 1));
        hx = lerp(APP_X + 180, keepBox.x + keepBox.width / 2, s);
        hy = lerp(APP_Y + 370, keepBox.y + keepBox.height / 2, s) + Math.sin(s * Math.PI) * 28;
        hPressed = tMs >= 5260 && tMs <= 5440;
      }
      if (tMs < 5400) {
        hTrail.push({ x: hx, y: hy });
        if (hTrail.length > 12) hTrail.shift();
      } else {
        hTrail.length = 0;
      }

      let ax = APP_X + APP_W - 140;
      let ay = APP_Y + 160;
      let aPressed = false;
      if (tMs < 2200) {
        ax = APP_X + APP_W - 140 + Math.sin(tMs * 0.002) * 4;
        ay = APP_Y + 160;
      } else if (tMs < 3350) {
        const s = minimumJerk(clamp((tMs - 2200) / 800, 0, 1));
        ax = lerp(APP_X + APP_W - 140, stageX + stageW - 130, s);
        ay = lerp(APP_Y + 160, stageY + 210, s) - Math.sin(s * Math.PI) * 28;
      } else if (tMs < 4150) {
        const s = minimumJerk(clamp((tMs - 3350) / 400, 0, 1));
        ax = lerp(stageX + stageW - 130, stageX + stageW - 140, s);
        ay = lerp(stageY + 210, stageY + 22, s);
        aPressed = tMs >= 3670 && tMs <= 3840;
      } else {
        const s = minimumJerk(clamp((tMs - 4150) / 680, 0, 1));
        ax = lerp(stageX + stageW - 140, APP_X + APP_W - 140, s);
        ay = lerp(stageY + 22, APP_Y + 290, s);
      }
      if (tMs >= 2200 && tMs < 4900) {
        aTrail.push({ x: ax, y: ay });
        if (aTrail.length > 14) aTrail.shift();
      } else {
        aTrail.length = 0;
      }

      shapes.push(
        ...cleanCursor(ax, ay, { kind: "agent", label: "Agent", trail: aTrail, pressed: aPressed }),
        ...cleanCursor(hx, hy, { kind: "human", label: "Zack", trail: hTrail, pressed: hPressed }),
        ...darkFade(Math.max(fadeIn, fadeOut)),
      );
      await emit(shapes);
    }
  }

  // =========================================================================
  // SCENE 3: 02 — POLITE CO-DRIVING (LIVE TYPING + SDF YIELD + MID-FLIGHT TRACKING)
  // =========================================================================
  await renderChapter("02", "Polite co-driving.", "Keep typing. Cursors step around each other and track live layout.");
  {
    const total = 396;
    const inputBox: Area = { x: APP_X + 28, y: APP_Y + 124, width: APP_W - 56, height: 48 };
    const fullNote = "v4.2: native 120 fps motion engine + polite co-driving";
    const row1Y = APP_Y + 224;
    const row2Y = APP_Y + 324;
    const row3Y = APP_Y + 424;
    const hTrail: { x: number; y: number }[] = [];
    const aTrail: { x: number; y: number }[] = [];

    const dmgCheckPt = { x: APP_X + APP_W - 118, y: row2Y + 42 };
    let agentIntercept = planPointerPath(dmgCheckPt, { x: APP_X + APP_W - 118, y: row1Y + 42 }, [], { width: W, height: H }, 100, 1.6);

    for (let f = 0; f < total; f++) {
      const tMs = (f / FPS) * 1000;
      const fadeIn = f < 10 ? 1 - ease(f / 10, "out") : 0;
      const fadeOut = f > total - 10 ? ease((f - (total - 10)) / 10, "in") : 0;

      const shapes: Shape[] = [
        ...darkAppWindow(APP_X, APP_Y, APP_W, APP_H, "Release Pipeline", "synced"),
        ...windowHeaderStrip("Release v4.2", "Human keeps uninterrupted focus while Agent navigates live layout"),
      ];

      const typedChars = Math.min(fullNote.length, Math.floor((tMs / 2200) * fullNote.length));
      const typedText = fullNote.slice(0, typedChars);
      const typingFocused = tMs < 2450;
      const blink = Math.floor(tMs / 380) % 2 === 0;
      shapes.push(
        box(inputBox.x, inputBox.y, inputBox.width, inputBox.height, FILM.card, {
          radius: 4,
          border: typingFocused ? FILM.bone : FILM.border,
          borderWidth: typingFocused ? 1.5 : 1,
        }),
        mono(inputBox.x + 16, inputBox.y + 15, typedText, 13.5, FILM.boneBright),
      );
      if (typingFocused && blink) {
        const caretX = inputBox.x + 16 + measureWidth(typedText, 13.5, false, true) + 2;
        shapes.push(box(caretX, inputBox.y + 12, 2, 24, FILM.boneBright));
      }
      if (typingFocused) {
        shapes.push(...tagBadge(inputBox.x + inputBox.width - 142, inputBox.y + 12, "Zack typing...", { fg: FILM.bone, bg: FILM.cardHi, border: FILM.borderHi, height: 24, size: 10 }));
      }

      mono(APP_X + 28, APP_Y + 194, "PRE-FLIGHT CHECKLIST", 10.5, FILM.dim, { bold: true });
      shapes.push(mono(APP_X + 28, APP_Y + 194, "PRE-FLIGHT CHECKLIST", 10.5, FILM.dim, { bold: true }));

      const dmgChecked = tMs >= 2050;
      const dragStartMs = 2600;
      const dragDurMs = 1550;
      const hDragging = tMs >= dragStartMs && tMs < dragStartMs + dragDurMs;
      const hDragTau = clamp((tMs - dragStartMs) / dragDurMs, 0, 1);
      const hDropped = tMs >= dragStartMs + dragDurMs;

      const metalY = hDropped
        ? spring(row3Y - 6, row3Y, tMs - (dragStartMs + dragDurMs), 420, 28)
        : hDragging
          ? lerp(row1Y, row3Y, minimumJerk(hDragTau))
          : row1Y;
      const metalX = hDragging ? APP_X + 28 - Math.sin(minimumJerk(hDragTau) * Math.PI) * 18 : APP_X + 28;

      const dmgShiftUp = tMs >= 3100 ? spring(0, -(row2Y - row1Y), tMs - 3100, 380, 30) : 0;
      const edgeShiftUp = tMs >= 3550 ? spring(0, -(row3Y - row2Y), tMs - 3550, 380, 30) : 0;
      const metalVerified = tMs >= 5050;

      if (hDragging) {
        shapes.push(box(APP_X + 28, row3Y, APP_W - 56, 84, FILM.card, { radius: 4, border: FILM.borderHi, borderWidth: 1, alpha: 0.35 }));
      }

      const drawRow = (x: number, y: number, title: string, sub: string, badge: string, active: boolean, elevated = false) => {
        if (elevated) shapes.push(box(x + 6, y + 10, APP_W - 56, 84, FILM.black, { radius: 4, alpha: 0.55 }));
        shapes.push(
          box(x, y, APP_W - 56, 84, elevated ? FILM.cardHi : FILM.card, {
            radius: 4,
            border: elevated ? FILM.bone : active ? FILM.borderHi : FILM.border,
            borderWidth: elevated ? 1.6 : 1,
          }),
          txt(x + 22, y + 17, title, 15, FILM.boneBright, { bold: true }),
          txt(x + 22, y + 46, sub, 12, FILM.ash),
          ...tagBadge(x + APP_W - 216, y + 27, badge, {
            fg: active ? FILM.black : FILM.bone,
            bg: active ? FILM.boneBright : FILM.panel,
            border: active ? FILM.boneBright : FILM.borderHi,
            height: 28,
            size: 11,
            width: 136,
          }),
        );
      };

      drawRow(APP_X + 28, row2Y + dmgShiftUp, "Sign macOS binary delta", "Notarized Ed25519 live-update patch", dmgChecked ? "✓ Signed" : "Pending", dmgChecked);
      drawRow(APP_X + 28, row3Y + edgeShiftUp, "Warm edge cache", "Global content-addressed chunks", "Ready", false);
      drawRow(
        metalX,
        metalY,
        "Metal 120Hz Compositor",
        hDragging ? "Dragging to bottom of queue..." : metalVerified ? "Verified by Agent right where Zack dropped it" : "Zero-copy shared-memory instanced batches",
        metalVerified ? "✓ Verified" : "Needs check",
        metalVerified,
        hDragging,
      );

      let hx: number;
      let hy: number;
      if (tMs < 1850) {
        hx = APP_X + 560 + Math.sin(tMs * 0.003) * 16;
        hy = APP_Y + 266 + Math.cos(tMs * 0.0025) * 9;
      } else if (tMs < dragStartMs) {
        const s = minimumJerk(clamp((tMs - 1850) / 680, 0, 1));
        hx = lerp(APP_X + 560, APP_X + 280, s);
        hy = lerp(APP_Y + 266, row1Y + 42, s);
      } else if (hDragging) {
        hx = metalX + 252;
        hy = metalY + 42;
      } else {
        const s = minimumJerk(clamp((tMs - (dragStartMs + dragDurMs)) / 620, 0, 1));
        hx = lerp(APP_X + 280, APP_X + 180, s);
        hy = lerp(row3Y + 42, row3Y + 122, s);
      }
      if (tMs > 1850 && tMs < 4800) {
        hTrail.push({ x: hx, y: hy });
        if (hTrail.length > 10) hTrail.shift();
      } else {
        hTrail.length = 0;
      }

      let ax: number;
      let ay: number;
      let aPressed = false;
      if (tMs < 2350) {
        const humanBubble: Area = { x: hx - 60, y: hy - 38, width: 152, height: 90 };
        const politePath = planPointerPath({ x: APP_X + 160, y: APP_Y + 540 }, dmgCheckPt, [humanBubble], { width: W, height: H }, 120, 1.5);
        const tau = clamp((tMs - 320) / 1650, 0, 1);
        const cur = evalCubicBezier(politePath.start, politePath.cp1, politePath.cp2, politePath.end, minimumJerk(tau));
        ax = cur.x;
        ay = cur.y;
        aPressed = tMs >= 2000 && tMs <= 2160;

        if (tau > 0.1 && tau < 0.92) {
          for (let seg = 0; seg < 18; seg += 2) {
            const a0 = (seg / 18) * Math.PI * 2;
            const a1 = ((seg + 1) / 18) * Math.PI * 2;
            const arc = polyline(
              [
                { x: hx + 16 + Math.cos(a0) * 60, y: hy + 8 + Math.sin(a0) * 60 },
                { x: hx + 16 + Math.cos(a1) * 60, y: hy + 8 + Math.sin(a1) * 60 },
              ],
              1.4,
              FILM.oxblood,
              0.55,
            );
            if (arc) shapes.push(arc);
          }
          shapes.push(...tagBadge(hx - 36, hy - 72, "Agent yielding space", { fg: FILM.bone, bg: FILM.oxbloodSoft, border: FILM.oxbloodLine, height: 22, size: 10 }));
        }
        if (tau > 0.02 && tau < 0.98) {
          aTrail.push(cur);
          if (aTrail.length > 14) aTrail.shift();
        } else {
          aTrail.length = 0;
        }
      } else {
        const liveTarget = { x: metalX + APP_W - 148, y: metalY + 41 };
        agentIntercept = retargetPointerPath(agentIntercept, liveTarget);
        const tau = clamp((tMs - 2750) / 2250, 0, 1);
        const cur = evalCubicBezier(agentIntercept.start, agentIntercept.cp1, agentIntercept.cp2, agentIntercept.end, minimumJerk(tau));
        ax = cur.x;
        ay = cur.y;
        aPressed = tMs >= 5000 && tMs <= 5180;

        if (tau > 0.05 && tau < 0.96) {
          for (let k = 0; k < 26; k += 2) {
            const p0 = evalCubicBezier(agentIntercept.start, agentIntercept.cp1, agentIntercept.cp2, agentIntercept.end, k / 26);
            const p1 = evalCubicBezier(agentIntercept.start, agentIntercept.cp1, agentIntercept.cp2, agentIntercept.end, (k + 1) / 26);
            const seg = polyline([p0, p1], 1.6, FILM.oxblood, 0.45);
            if (seg) shapes.push(seg);
          }
          aTrail.push(cur);
          if (aTrail.length > 14) aTrail.shift();
        } else {
          aTrail.length = 0;
        }
      }

      shapes.push(
        ...cleanCursor(ax, ay, { kind: "agent", label: "Agent", trail: aTrail, pressed: aPressed }),
        ...cleanCursor(hx, hy, { kind: "human", label: "Zack", trail: hTrail, pressed: hDragging }),
        ...darkFade(Math.max(fadeIn, fadeOut)),
      );
      await emit(shapes);
    }
  }

  // =========================================================================
  // SCENE 4: 03 — TWO-HANDED CO-DESIGN (SKETCH -> MINIMUM-JERK + DUAL DRAG)
  // =========================================================================
  await renderChapter("03", "Two-handed co-design.", "Sketch rough intent. Refine and ship together in real time.");
  {
    const total = 360;
    const padX = APP_X + 28;
    const padY = APP_Y + 120;
    const padW = APP_W - 56;
    const padH = 148;
    const pStart = { x: padX + 90, y: padY + 116 };
    const pEnd = { x: padX + padW - 90, y: padY + 68 };

    const colTop = APP_Y + 286;
    const colH = 296;
    const leftColX = APP_X + 28;
    const rightColX = APP_X + 576;
    const colW = 524;
    const cardW = 492;
    const cardH = 72;

    const hCardStart = { x: leftColX + 16, y: colTop + 42 };
    const hCardEnd = { x: rightColX + 16, y: colTop + 42 };
    const aCardStart = { x: leftColX + 16, y: colTop + 126 };
    const aCardEnd = { x: rightColX + 16, y: colTop + 126 };
    const hTrail: { x: number; y: number }[] = [];
    const aTrail: { x: number; y: number }[] = [];

    for (let f = 0; f < total; f++) {
      const tMs = (f / FPS) * 1000;
      const fadeIn = f < 10 ? 1 - ease(f / 10, "out") : 0;
      const fadeOut = f > total - 12 ? ease((f - (total - 12)) / 12, "in") : 0;

      const shapes: Shape[] = [
        ...darkAppWindow(APP_X, APP_Y, APP_W, APP_H, "Co-Design Studio", "0 conflicts"),
        ...windowHeaderStrip("Sketch & Ship Together", "Rough human stroke refined to minimum-jerk · Simultaneous dual drag"),
      ];

      const sketchTau = clamp((tMs - 150) / 1250, 0, 1);
      const refineTau = clamp((tMs - 1600) / 950, 0, 1);
      shapes.push(
        box(padX, padY, padW, padH, 0x0c0c0e, { radius: 4, border: FILM.border, borderWidth: 1 }),
        mono(padX + 16, padY + 11, "SHARED MOTION CANVAS", 10.5, FILM.dim, { bold: true }),
      );
      for (let gx = padX + 64; gx < padX + padW - 24; gx += 64) {
        shapes.push(box(gx, padY + 34, 1, padH - 42, 0x17171a));
      }
      shapes.push(dot(pStart.x, pStart.y, 5, FILM.bone), dot(pEnd.x, pEnd.y, 5, FILM.oxblood));

      const roughPts: { x: number; y: number }[] = [];
      const roughCount = Math.max(2, Math.round(sketchTau * 44));
      for (let i = 0; i <= roughCount; i++) {
        const u = i / 44;
        const wobY = Math.sin(u * 24) * 5 + Math.cos(u * 15) * 3.5;
        roughPts.push({ x: lerp(pStart.x, pEnd.x, u), y: lerp(pStart.y, pEnd.y, u) - Math.sin(u * Math.PI) * 46 + wobY });
      }
      if (tMs >= 150) {
        const rl = polyline(roughPts, 2, FILM.ash, refineTau > 0 ? lerp(0.85, 0.22, refineTau) : 0.85);
        if (rl) shapes.push(rl);
      }

      const cp1 = { x: pStart.x + 260, y: pStart.y - 68 };
      const cp2 = { x: pEnd.x - 240, y: pEnd.y - 20 };
      if (refineTau > 0.01) {
        const smoothPts: { x: number; y: number }[] = [];
        const sc = Math.max(2, Math.round(refineTau * 46));
        for (let i = 0; i <= sc; i++) smoothPts.push(evalCubicBezier(pStart, cp1, cp2, pEnd, i / 46));
        const sl = polyline(smoothPts, 2.8, FILM.boneBright, 0.95);
        if (sl) shapes.push(sl);
        const dotCount = Math.round(refineTau * 16);
        for (let k = 0; k <= dotCount; k++) {
          const p = evalCubicBezier(pStart, cp1, cp2, pEnd, minimumJerk(k / 16));
          shapes.push(dot(p.x, p.y, 3.6, k === 16 ? FILM.oxblood : FILM.bg, FILM.boneBright, 1, 1.5));
        }
        shapes.push(...tagBadge(padX + padW - 228, padY + 9, "Agent refined: min-jerk ✓", { fg: FILM.boneBright, bg: FILM.oxbloodSoft, border: FILM.oxbloodLine, height: 22, size: 10 }));
      } else if (sketchTau > 0.05) {
        shapes.push(...tagBadge(padX + padW - 188, padY + 9, "Zack sketching...", { fg: FILM.bone, bg: FILM.cardHi, border: FILM.borderHi, height: 22, size: 10 }));
      }

      const bothDropped = tMs >= 4850;
      const dropMs = Math.max(0, tMs - 4850);
      shapes.push(
        box(leftColX, colTop, colW, colH, 0x0d0d10, { radius: 4, border: FILM.border, borderWidth: 1 }),
        box(leftColX + 1, colTop + 1, colW - 2, 28, FILM.card),
        mono(leftColX + 14, colTop + 8, `READY TO SHIP  ·  ${bothDropped ? 1 : 3}`, 10.5, FILM.ash, { bold: true }),

        box(rightColX, colTop, colW, colH, 0x0d0d10, { radius: 4, border: tMs >= 3750 ? FILM.borderHi : FILM.border, borderWidth: 1 }),
        box(rightColX + 1, colTop + 1, colW - 2, 28, FILM.cardHi),
        mono(rightColX + 14, colTop + 8, `SHIPPED  ·  ${bothDropped ? 3 : 1}`, 10.5, FILM.boneBright, { bold: true }),
      );

      const partY = tMs >= 3850 ? spring(0, 168, tMs - 3850, 360, 28) : 0;
      shapes.push(
        box(rightColX + 16, colTop + 42 + partY, cardW, cardH, FILM.card, { radius: 4, border: FILM.border, borderWidth: 1 }),
        txt(rightColX + 32, colTop + 57 + partY, "OKLCH Adaptive Contrast", 14, FILM.bone, { bold: true }),
        ...tagBadge(rightColX + 32, colTop + 83 + partY, "✓ Shipped", { fg: FILM.ash, bg: FILM.panel, border: FILM.border, height: 20, size: 10 }),
      );

      const leftUp = tMs >= 3350 ? spring(0, -168, tMs - 3350, 360, 28) : 0;
      shapes.push(
        box(leftColX + 16, colTop + 210 + leftUp, cardW, cardH, FILM.card, { radius: 4, border: FILM.border, borderWidth: 1 }),
        txt(leftColX + 32, colTop + 225 + leftUp, "VoiceOver Native Tree", 14, FILM.bone, { bold: true }),
        ...tagBadge(leftColX + 32, colTop + 251 + leftUp, "Ready", { fg: FILM.dim, bg: FILM.panel, border: FILM.border, height: 20, size: 10 }),
      );

      const hDragTau = clamp((tMs - 3050) / 1650, 0, 1);
      const aDragTau = clamp((tMs - 3200) / 1650, 0, 1);
      const hDragging = tMs >= 3050 && tMs < 4700;
      const aDragging = tMs >= 3200 && tMs < 4850;
      const hs = minimumJerk(hDragTau);
      const as = minimumJerk(aDragTau);

      const hCardX = lerp(hCardStart.x, hCardEnd.x, hs);
      const hCardY = lerp(hCardStart.y, hCardEnd.y, hs) - Math.sin(hs * Math.PI) * 36;
      const aCardX = lerp(aCardStart.x, aCardEnd.x, as);
      const aCardY = lerp(aCardStart.y, aCardEnd.y, as) + Math.sin(as * Math.PI) * 30;
      const hShipped = tMs >= 4700;
      const aShipped = tMs >= 4850;

      if (hDragging) shapes.push(box(hCardX + 6, hCardY + 10, cardW, cardH, FILM.black, { radius: 4, alpha: 0.6 }));
      shapes.push(
        box(hCardX, hCardY, cardW, cardH, hDragging ? FILM.cardHi : FILM.card, {
          radius: 4,
          border: hDragging || hShipped ? FILM.bone : FILM.borderHi,
          borderWidth: hDragging ? 1.5 : 1,
        }),
        txt(hCardX + 18, hCardY + 14, "OAuth Passkeys", 14, FILM.boneBright, { bold: true }),
        ...tagBadge(hCardX + 18, hCardY + 41, hShipped ? "✓ Shipped" : "Ready", {
          fg: hShipped ? FILM.black : FILM.bone,
          bg: hShipped ? FILM.boneBright : FILM.panel,
          border: FILM.borderHi,
          height: 20,
          size: 10,
        }),
      );

      if (aDragging) shapes.push(box(aCardX + 6, aCardY + 10, cardW, cardH, FILM.black, { radius: 4, alpha: 0.6 }));
      shapes.push(
        box(aCardX, aCardY, cardW, cardH, aDragging ? FILM.oxbloodSoft : FILM.card, {
          radius: 4,
          border: aDragging ? FILM.oxblood : aShipped ? FILM.bone : FILM.borderHi,
          borderWidth: aDragging ? 1.5 : 1,
        }),
        txt(aCardX + 18, aCardY + 14, "Metal 120Hz Compositor", 14, FILM.boneBright, { bold: true }),
        ...tagBadge(aCardX + 18, aCardY + 41, aShipped ? "✓ Shipped" : "Ready", {
          fg: aShipped ? FILM.black : FILM.bone,
          bg: aShipped ? FILM.boneBright : FILM.panel,
          border: aShipped ? FILM.boneBright : FILM.oxbloodLine,
          height: 20,
          size: 10,
        }),
      );

      let hx: number;
      let hy: number;
      if (tMs < 150) {
        hx = pStart.x;
        hy = pStart.y;
      } else if (tMs < 1450) {
        const last = roughPts.at(-1)!;
        hx = last.x;
        hy = last.y;
      } else if (tMs < 3050) {
        const s = minimumJerk(clamp((tMs - 2250) / 760, 0, 1));
        hx = lerp(pEnd.x, hCardStart.x + 250, s);
        hy = lerp(pEnd.y, hCardStart.y + 36, s);
      } else {
        hx = hCardX + 250;
        hy = hCardY + 36;
      }

      let ax: number;
      let ay: number;
      if (tMs < 1600) {
        const s = minimumJerk(clamp((tMs - 900) / 660, 0, 1));
        ax = lerp(padX + padW - 90, pStart.x + 10, s);
        ay = lerp(padY + 110, pStart.y - 6, s);
      } else if (tMs < 2550) {
        const p = evalCubicBezier(pStart, cp1, cp2, pEnd, minimumJerk(refineTau));
        ax = p.x;
        ay = p.y;
      } else if (tMs < 3200) {
        const s = minimumJerk(clamp((tMs - 2550) / 620, 0, 1));
        ax = lerp(pEnd.x, aCardStart.x + 280, s);
        ay = lerp(pEnd.y, aCardStart.y + 36, s);
      } else {
        ax = aCardX + 280;
        ay = aCardY + 36;
      }

      if ((tMs >= 150 && tMs < 1450) || (tMs >= 2250 && tMs < 4700)) {
        hTrail.push({ x: hx, y: hy });
        if (hTrail.length > 12) hTrail.shift();
      } else {
        hTrail.length = 0;
      }
      if (tMs >= 1600 && tMs < 4850) {
        aTrail.push({ x: ax, y: ay });
        if (aTrail.length > 14) aTrail.shift();
      } else {
        aTrail.length = 0;
      }

      if (dropMs > 160) {
        const doneA = ease(clamp((dropMs - 160) / 240, 0, 1), "out");
        shapes.push(...tagBadge(leftColX + 16, colTop + 246, "✓ Both shipped in sync · 0 conflicts", { fg: FILM.black, bg: FILM.boneBright, border: FILM.boneBright, height: 26, size: 10.5, alpha: doneA }));
      }

      shapes.push(
        ...cleanCursor(ax, ay, { kind: "agent", label: "Agent", trail: aTrail, pressed: aDragging || (tMs >= 1600 && tMs < 2550) }),
        ...cleanCursor(hx, hy, { kind: "human", label: "Zack", trail: hTrail, pressed: hDragging || (tMs >= 150 && tMs < 1400) }),
        ...darkFade(Math.max(fadeIn, fadeOut)),
      );
      await emit(shapes);
    }
  }

  // =========================================================================
  // SCENE 5 (3.2s · 192 frames): QUIET, HEAVY END CARD — WINGED DOOMED SIGIL ON 35MM FILM
  // =========================================================================
  {
    const total = 192;
    for (let f = 0; f < total; f++) {
      const tMs = (f / FPS) * 1000;
      const aLogo = ease(clamp(tMs / 420, 0, 1), "out");
      const aTag = ease(clamp((tMs - 260) / 380, 0, 1), "out");
      const aCmd = ease(clamp((tMs - 500) / 380, 0, 1), "out");
      const fadeOut = f > total - 18 ? ease((f - (total - 18)) / 18, "in") : 0;

      const shapes: Shape[] = [
        sigil(190, 96, 900, 360, aLogo),
        centeredText("Humans and agents. Moving together at 120 FPS.", 492, 24, FILM.boneBright, { bold: true, alpha: aTag }),
        centeredText("doomed start  ·  doomed drive  ·  doomed motion", 554, 14, FILM.ash, { bold: false, mono: true, alpha: aCmd }),
        ...darkFade(fadeOut),
      ];
      await emit(shapes);
    }
  }

  ffmpeg.stdin.end();
  const [exitCode, stderr] = await Promise.all([ffmpeg.exited, new Response(ffmpeg.stderr).text()]);
  releaseContext(ctx);
  if (exitCode !== 0) throw new Error(`ffmpeg failed (code ${exitCode}):\n${stderr}`);
  console.log(`Rendered ${frameIdx} frames (${(frameIdx / FPS).toFixed(1)}s @ ${FPS} FPS, ${pxW}x${pxH}) -> ${OUT_PATH}`);
}

await main();
