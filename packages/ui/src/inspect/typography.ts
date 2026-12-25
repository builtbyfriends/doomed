// Headless typography & visual hierarchy analyzer over Doomed's pure Element tree and rendered TextLine shapes.
// Zero browser, zero screenshot, zero VLM dependencies; written for O((N+M) log M) scaling and Bun AOT monomorphism.
import { flagEnabled } from "@doomed/protocol/flags";
import type { Look } from "@doomed/protocol/tokens";
import { signalNames } from "@doomed/protocol/tokens";
import type { Area, Shape, TextLine } from "@doomed/window";
import type { Element } from "../feature";

export type TypographyRule =
  | "type-measure-long"
  | "type-leading-tight"
  | "type-widow-line"
  | "type-scale-sprawl"
  | "hierarchy-inverted"
  | "hierarchy-heading-proximity"
  | "hierarchy-flat"
  | "hierarchy-emphasis-dilution";

export interface TypographyFinding {
  rule: TypographyRule;
  severity: "error" | "warning";
  label?: string;
  detail: string;
  rect?: Area;
  otherRect?: Area;
}

export interface VisualRow {
  y: number;
  width: number;
  height: number;
  text: string;
}

export interface TextBlock {
  element: Element;
  parent: Element | undefined;
  surfaceScope: Element | undefined;
  x: number;
  y: number;
  width: number;
  height: number;
  lines: TextLine[];
  rows: VisualRow[];
  text: string;
  size: number;
  bold: boolean;
  mono: boolean;
  serif: boolean;
  italic: boolean;
  color: number;
  isHeading: boolean;
  isMuted: boolean;
  inControl: boolean;
  inGrid: boolean;
  align: string;
}

export interface VisualNeighbor {
  element: Element;
  surfaceScope: Element | undefined;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DividerSpan {
  x: number;
  y: number;
  width: number;
  bottom: number;
}

export interface CollectedTextLayout {
  textLines: TextLine[];
  blocks: TextBlock[];
  neighbors: VisualNeighbor[];
  dividers: DividerSpan[];
}

interface IndexedLine {
  line: TextLine;
  cx: number;
  cy: number;
  width: number;
  height: number;
}

const CONTROL_TYPES = /* @__PURE__ */ new Set(["Press", "Input", "TextArea", "Choice", "Canvas"]);
const GRID_ROLES = /* @__PURE__ */ new Set(["grid", "table", "row", "gridcell", "columnheader", "rowheader"]);

function median(values: number[]): number {
  const n = values.length;
  if (n === 0) return 0;
  const sorted: number[] = [];
  for (let i = 0; i < n; i++) sorted.push(values[i]!);
  sorted.sort((a, b) => a - b);
  const mid = n >> 1;
  return n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function areaOfBlock(b: TextBlock): Area {
  return { x: b.x, y: b.y, width: b.width, height: b.height };
}

function areaOfNeighbor(n: VisualNeighbor): Area {
  return { x: n.x, y: n.y, width: n.width, height: n.height };
}

/** Binary searches y-sorted text lines whose center lies within `[rx - 1.5, rx + rw + 1.5] × [ry - 1.5, ry + rh + 1.5]`. */
function matchLinesInBox(indexed: IndexedLine[], rx: number, ry: number, rw: number, rh: number): TextLine[] {
  const minY = ry - 1.5;
  const maxY = ry + rh + 1.5;
  const minX = rx - 1.5;
  const maxX = rx + rw + 1.5;
  let lo = 0;
  let hi = indexed.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (indexed[mid]!.cy < minY) lo = mid + 1;
    else hi = mid;
  }
  const matched: TextLine[] = [];
  for (let i = lo; i < indexed.length; i++) {
    const item = indexed[i]!;
    if (item.cy > maxY) break;
    if (item.cx >= minX && item.cx <= maxX) matched.push(item.line);
  }
  return matched;
}

function groupRows(lines: TextLine[]): VisualRow[] {
  const n = lines.length;
  if (n === 1) {
    const line = lines[0]!;
    return [
      {
        y: line.y,
        width: line.width ?? 0,
        height: line.height ?? line.size,
        text: line.text,
      },
    ];
  }
  const sorted: TextLine[] = [];
  for (let i = 0; i < n; i++) sorted.push(lines[i]!);
  sorted.sort((a, b) => (Math.abs(a.y - b.y) <= 2 ? a.x - b.x : a.y - b.y));
  const rows: {
    y: number;
    left: number;
    right: number;
    height: number;
    text: string;
  }[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const line = sorted[i]!;
    const w = line.width ?? 0;
    const h = line.height ?? line.size;
    const last = rows.length > 0 ? rows[rows.length - 1] : undefined;
    if (last !== undefined && Math.abs(line.y - last.y) <= 2) {
      if (line.x < last.left) last.left = line.x;
      if (line.x + w > last.right) last.right = line.x + w;
      if (h > last.height) last.height = h;
      last.text += line.text;
    } else {
      rows.push({
        y: line.y,
        left: line.x,
        right: line.x + w,
        height: h,
        text: line.text,
      });
    }
  }
  const out: VisualRow[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    out.push({
      y: r.y,
      width: r.right - r.left,
      height: r.height,
      text: r.text,
    });
  }
  return out;
}

function prominence(block: TextBlock): number {
  return block.size * (block.bold ? 1.18 : 1.0) * (block.isMuted ? 0.85 : 1.0);
}

function horizontalOverlapCoords(ax: number, aw: number, bx: number, bw: number): number {
  return Math.min(ax + aw, bx + bw) - Math.max(ax, bx);
}

/**
 * Single-pass O((N + M) log M) collector for outermost visible Text elements, visual neighbor blocks,
 * Divider areas, and matched TextLine shapes. Reused across APCA prose classification, Band-1 typography,
 * and Band-2 stylistics so a frame is never walked twice.
 */
function indexTextLines(shapes: readonly Shape[], skip?: ReadonlySet<Shape>): IndexedLine[] {
  const indexed: IndexedLine[] = [];
  for (let i = 0; i < shapes.length; i++) {
    const s = shapes[i]!;
    if (skip !== undefined && skip.has(s)) continue;
    if (!("text" in s)) continue;
    const line = s as TextLine;
    if (line.text.trim().length === 0) continue;
    const w = line.width ?? 0;
    const h = line.height ?? line.size;
    indexed.push({
      line,
      cx: line.x + w / 2,
      cy: line.y + h / 2,
      width: w,
      height: h,
    });
  }
  indexed.sort((a, b) => a.cy - b.cy);
  return indexed;
}

export function collectTextLayout(
  elements: Element[],
  shapes: Shape[],
  areas: ReadonlyMap<Element, Area>,
  look: Look,
  includeNeighbors = true,
  overlayShapes?: ReadonlyMap<Element, readonly Shape[]>,
): CollectedTextLayout {
  const textLines: TextLine[] = [];
  for (let i = 0; i < shapes.length; i++) {
    const s = shapes[i]!;
    if (!("text" in s)) continue;
    const line = s as TextLine;
    if (line.text.trim().length === 0) continue;
    textLines.push(line);
  }

  let overlayShapeSet: Set<Shape> | undefined;
  let overlayIndexed: Map<Element, IndexedLine[]> | undefined;
  if (overlayShapes !== undefined && overlayShapes.size > 0) {
    overlayShapeSet = new Set<Shape>();
    overlayIndexed = new Map<Element, IndexedLine[]>();
    for (const [ov, ovShapes] of overlayShapes) {
      for (let i = 0; i < ovShapes.length; i++) overlayShapeSet.add(ovShapes[i]!);
      overlayIndexed.set(ov, indexTextLines(ovShapes));
    }
  }
  const baseIndexed = indexTextLines(shapes, overlayShapeSet);

  const blocks: TextBlock[] = [];
  const neighbors: VisualNeighbor[] = [];
  const dividers: DividerSpan[] = [];
  const mutedColor = look.color.muted;

  const walk = (
    list: Element[],
    parent: Element | undefined,
    surfaceScope: Element | undefined,
    inControl: boolean,
    inGrid: boolean,
    activeOverlay: Element | undefined,
  ) => {
    for (let i = 0; i < list.length; i++) {
      const el = list[i]!;
      const props = el.props;
      if (el.type === "Overlay" && props?.open === false) continue;

      if (el.type === "Divider") {
        if (includeNeighbors) {
          const rect = areas.get(el);
          if (rect !== undefined && rect.width > 0 && rect.height >= 0) {
            dividers.push({
              x: rect.x,
              y: rect.y,
              width: rect.width,
              bottom: rect.y + rect.height,
            });
          }
        }
        continue;
      }

      const isControl = CONTROL_TYPES.has(el.type);
      const nextControl = inControl || isControl;
      const a11yRole = props?.a11y?.role;
      const nextGrid = inGrid || (typeof a11yRole === "string" && GRID_ROLES.has(a11yRole));

      // Record child Surfaces and interactive/media blocks as visual neighbors inside the enclosing `surfaceScope`
      // so headings introducing cards, tables, buttons, or inputs measure their true gap to that block.
      if (includeNeighbors && (el.type === "Surface" || el.type === "Image" || isControl)) {
        const rect = areas.get(el);
        if (rect !== undefined && rect.width > 0 && rect.height > 0) {
          neighbors.push({
            element: el,
            surfaceScope,
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
          });
        }
      }

      if (el.type === "Text") {
        const rect = areas.get(el);
        const layerLines = activeOverlay !== undefined ? overlayIndexed?.get(activeOverlay) : baseIndexed;
        if (rect !== undefined && rect.width > 0 && rect.height > 0 && layerLines !== undefined && layerLines.length > 0) {
          const rx = rect.x;
          const ry = rect.y;
          const rw = rect.width;
          const rh = rect.height;
          const matched = matchLinesInBox(layerLines, rx, ry, rw, rh);
          if (matched.length > 0) {
            const rows = groupRows(matched);
            const first = matched[0]!;
            let joined = rows[0]!.text;
            for (let r = 1; r < rows.length; r++) {
              joined += " " + rows[r]!.text;
            }
            const text = joined.trim();
            if (text.length > 0) {
              if (includeNeighbors && !nextControl) {
                neighbors.push({
                  element: el,
                  surfaceScope,
                  x: rx,
                  y: ry,
                  width: rw,
                  height: rh,
                });
              }
              const alignRaw = props?.align;
              blocks.push({
                element: el,
                parent,
                surfaceScope,
                x: rx,
                y: ry,
                width: rw,
                height: rh,
                lines: matched,
                rows,
                text,
                size: first.size,
                bold: first.bold === true,
                mono: Boolean(props?.mono || first.mono),
                serif: Boolean(props?.serif || first.serif),
                italic: Boolean(props?.italic || first.italic),
                color: first.color,
                isHeading: props?.role === "heading",
                isMuted: props?.color === "muted" || first.color === mutedColor,
                inControl: nextControl,
                inGrid: nextGrid,
                align: typeof alignRaw === "string" ? alignRaw : "start",
              });
            }
          }
        }
        // Outermost Text owns nested inline Text spans; do not recurse into spans as separate blocks.
        continue;
      }

      const kids = props?.children;
      if (Array.isArray(kids) && kids.length > 0) {
        const nextOverlay = el.type === "Overlay" ? el : activeOverlay;
        const nextSurface = el.type === "Surface" || el.type === "Overlay" ? el : surfaceScope;
        walk(kids, el, nextSurface, nextControl, nextGrid, nextOverlay);
      }
    }
  };

  if (textLines.length > 0) walk(elements, undefined, undefined, false, false, undefined);
  return { textLines, blocks, neighbors, dividers };
}

/** Returns rendered `TextLine` shapes belonging to fluent body prose (multi-line or >= 40 chars outside controls/grids/code). */
export function fluentProseLines(layout: CollectedTextLayout): Set<TextLine> {
  const prose = new Set<TextLine>();
  const { blocks } = layout;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]!;
    if (b.inControl || b.inGrid || b.isHeading || b.mono) continue;
    if (b.rows.length >= 2 || b.text.length >= 40) {
      const lines = b.lines;
      for (let j = 0; j < lines.length; j++) prose.add(lines[j]!);
    }
  }
  return prose;
}

/** Runs deterministic mechanical typography & visual hierarchy checks on a pre-collected frame text layout. */
export function auditTypography(layout: CollectedTextLayout, look: Look, inputRects: Area[]): TypographyFinding[] {
  const findings: TypographyFinding[] = [];
  if (!flagEnabled("typography_hierarchy_audit")) return findings;
  const { textLines, blocks, neighbors, dividers } = layout;
  if (textLines.length === 0) return findings;

  const contentBlocks: TextBlock[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]!;
    if (!b.inControl && !b.inGrid && !b.mono) contentBlocks.push(b);
  }

  // 1. Long prose measure (`type-measure-long`): non-final wrapped lines exceeding 80 ch (WCAG 1.4.8)
  for (let i = 0; i < contentBlocks.length; i++) {
    const b = contentBlocks[i]!;
    if (b.rows.length < 3) continue;
    const nonFinalChars: number[] = [];
    for (let r = 0; r < b.rows.length - 1; r++) {
      nonFinalChars.push(b.rows[r]!.text.trim().length);
    }
    const medChars = median(nonFinalChars);
    if (medChars > 80) {
      findings.push({
        rule: "type-measure-long",
        severity: "warning",
        label: b.text.slice(0, 40),
        detail: `Prose block "${b.text.slice(0, 32)}…" averages ${Math.round(medChars)} chars/line across ${b.rows.length} lines (WCAG 1.4.8 recommends <= 80 ch; set maxWidth on the enclosing Stack)`,
        rect: areaOfBlock(b),
      });
    }
  }

  // 2. Cramped line-height (`type-leading-tight`): actual baseline pitch vs font size on multi-line text
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]!;
    if (b.inControl || b.rows.length < 2) continue;
    let minDelta = Infinity;
    for (let r = 0; r < b.rows.length - 1; r++) {
      const dy = b.rows[r + 1]!.y - b.rows[r]!.y;
      if (dy > 0 && dy < minDelta) minDelta = dy;
    }
    if (!Number.isFinite(minDelta)) continue;
    const minRatio = minDelta / b.size;
    const isHeadingSize = b.size >= 20;
    const errorFloor = isHeadingSize ? 1.02 : 1.1;
    const warnFloor = isHeadingSize ? 1.12 : 1.3;
    if (minRatio < warnFloor) {
      findings.push({
        rule: "type-leading-tight",
        severity: minRatio < errorFloor ? "error" : "warning",
        label: b.text.slice(0, 40),
        detail: `Multi-line ${isHeadingSize ? "heading" : "body"} "${b.text.slice(0, 32)}…" has line-height ratio ${minRatio.toFixed(2)}× (needs >= ${warnFloor.toFixed(2)}×)`,
        rect: areaOfBlock(b),
      });
    }
  }

  // 3. Widow / orphan final line (`type-widow-line`): single dangling short word at bottom of multi-line prose
  for (let i = 0; i < contentBlocks.length; i++) {
    const b = contentBlocks[i]!;
    if (b.rows.length < 3) continue;
    const nonFinalChars: number[] = [];
    const nonFinalWidths: number[] = [];
    for (let r = 0; r < b.rows.length - 1; r++) {
      const row = b.rows[r]!;
      nonFinalChars.push(row.text.trim().length);
      nonFinalWidths.push(row.width);
    }
    const medChars = median(nonFinalChars);
    const medWidth = median(nonFinalWidths);
    const last = b.rows[b.rows.length - 1]!;
    const lastText = last.text.trim();
    if (
      medChars >= 35 &&
      medWidth > 0 &&
      lastText.length > 0 &&
      lastText.length <= 12 &&
      !/\s/.test(lastText) &&
      last.width < 0.18 * medWidth
    ) {
      findings.push({
        rule: "type-widow-line",
        severity: "warning",
        label: lastText,
        detail: `Prose block ends with a single-word widow "${lastText}" (${Math.round((last.width / medWidth) * 100)}% of line width across ${b.rows.length} lines)`,
        rect: areaOfBlock(b),
      });
    }
  }

  // 4. Type-scale sprawl (`type-scale-sprawl`): > 6 distinct non-code rendered text style tuples on one screen
  const styleSet = new Set<string>();
  for (let i = 0; i < textLines.length; i++) {
    const t = textLines[i]!;
    if (t.mono) continue;
    const tw = t.width ?? 0;
    const th = t.height ?? t.size;
    const cx = t.x + tw / 2;
    const cy = t.y + th / 2;
    let inInput = false;
    for (let j = 0; j < inputRects.length; j++) {
      const r = inputRects[j]!;
      if (cx >= r.x && cx <= r.x + r.width && cy >= r.y && cy <= r.y + r.height) {
        inInput = true;
        break;
      }
    }
    if (inInput) continue;
    styleSet.add(`${Math.round(t.size)}px:${t.bold ? "B" : "R"}:${t.serif ? "serif" : "sans"}:${t.italic ? "I" : "N"}`);
  }
  if (styleSet.size > 6) {
    const sample: string[] = [];
    for (const s of styleSet) {
      sample.push(s);
      if (sample.length >= 8) break;
    }
    findings.push({
      rule: "type-scale-sprawl",
      severity: "warning",
      detail: `Screen uses ${styleSet.size} distinct non-code text styles (${sample.join(", ")}); consolidate to <= 6 consistent scale tiers`,
    });
  }

  // 5. Inverted heading hierarchy (`hierarchy-inverted`): semantic heading weaker/smaller than body in same section
  const byParent = new Map<Element | undefined, TextBlock[]>();
  for (let i = 0; i < contentBlocks.length; i++) {
    const b = contentBlocks[i]!;
    let list = byParent.get(b.parent);
    if (list === undefined) {
      list = [];
      byParent.set(b.parent, list);
    }
    list.push(b);
  }
  for (const siblings of byParent.values()) {
    for (let i = 0; i < siblings.length; i++) {
      const h = siblings[i]!;
      if (!h.isHeading) continue;
      const hProm = prominence(h);
      for (let j = 0; j < siblings.length; j++) {
        const body = siblings[j]!;
        if (body.isHeading) continue;
        if (body.y >= h.y - 1 && (h.size < body.size || hProm < prominence(body))) {
          findings.push({
            rule: "hierarchy-inverted",
            severity: "error",
            label: h.text.slice(0, 40),
            detail: `Heading "${h.text.slice(0, 32)}" (${h.size}px${h.bold ? " bold" : ""}) has weaker visual prominence than body "${body.text.slice(0, 32)}" (${body.size}px${body.bold ? " bold" : ""})`,
            rect: areaOfBlock(h),
            otherRect: areaOfBlock(body),
          });
          break;
        }
      }
    }
  }

  // 6. Gestalt heading proximity (`hierarchy-heading-proximity`): heading closer to previous block than its own content
  // Bucket neighbors by surfaceScope once so each heading scans only its own visual container.
  const neighborsByScope = new Map<Element | undefined, VisualNeighbor[]>();
  for (let i = 0; i < neighbors.length; i++) {
    const n = neighbors[i]!;
    let list = neighborsByScope.get(n.surfaceScope);
    if (list === undefined) {
      list = [];
      neighborsByScope.set(n.surfaceScope, list);
    }
    list.push(n);
  }
  for (let i = 0; i < contentBlocks.length; i++) {
    const h = contentBlocks[i]!;
    if (!h.isHeading) continue;
    const scopeNeighbors = neighborsByScope.get(h.surfaceScope);
    if (scopeNeighbors === undefined) continue;

    let prev: VisualNeighbor | undefined;
    let prevGap = Infinity;
    let next: VisualNeighbor | undefined;
    let nextGap = Infinity;
    const hBottom = h.y + h.height;

    for (let j = 0; j < scopeNeighbors.length; j++) {
      const other = scopeNeighbors[j]!;
      if (other.element === h.element) continue;
      if (horizontalOverlapCoords(h.x, h.width, other.x, other.width) <= 0) continue;
      const aboveGap = h.y - (other.y + other.height);
      if (aboveGap >= -1 && aboveGap < prevGap) {
        prevGap = aboveGap;
        prev = other;
      }
      const belowGap = other.y - hBottom;
      if (belowGap >= -1 && belowGap < nextGap) {
        nextGap = belowGap;
        next = other;
      }
    }

    if (prev === undefined || next === undefined) continue;
    const prevBottom = prev.y + prev.height;
    let hasDividerBetween = false;
    for (let d = 0; d < dividers.length; d++) {
      const div = dividers[d]!;
      if (
        div.y >= prevBottom - 1 &&
        div.bottom <= h.y + 1 &&
        horizontalOverlapCoords(h.x, h.width, div.x, div.width) > 0
      ) {
        hasDividerBetween = true;
        break;
      }
    }
    if (hasDividerBetween) continue;

    if (nextGap > 0 && prevGap >= 0 && prevGap < nextGap * 1.25) {
      findings.push({
        rule: "hierarchy-heading-proximity",
        severity: "warning",
        label: h.text.slice(0, 40),
        detail: `Heading "${h.text.slice(0, 32)}" sits closer to the preceding block (${Math.round(prevGap)} px above) than to its own content (${Math.round(nextGap)} px below); increase outer section gap or tighten inner heading gap`,
        rect: areaOfBlock(h),
        otherRect: areaOfNeighbor(next),
      });
    }
  }

  // 7. Flat monotone hierarchy (`hierarchy-flat`): content-bearing screen with 1 single text tier across all blocks
  let totalContentChars = 0;
  for (let i = 0; i < contentBlocks.length; i++) totalContentChars += contentBlocks[i]!.text.length;
  if (contentBlocks.length >= 5 && totalContentChars >= 200) {
    const tiers = new Set<string>();
    for (let i = 0; i < contentBlocks.length; i++) {
      const b = contentBlocks[i]!;
      tiers.add(`${Math.round(b.size)}:${b.bold ? 1 : 0}:${b.color}`);
    }
    if (tiers.size <= 1) {
      findings.push({
        rule: "hierarchy-flat",
        severity: "warning",
        detail: `All ${contentBlocks.length} content text blocks (${totalContentChars} chars) share identical size, weight, and color; establish clear heading/body/muted tiers`,
      });
    }
  }

  // 8. Emphasis dilution (`hierarchy-emphasis-dilution`): > 50% of body prose area shouting in bold or signal colors
  if (contentBlocks.length >= 4 && totalContentChars >= 150) {
    const signalColors = new Set<number>();
    const lookColor = look.color;
    const lookTint = look.tint;
    for (let i = 0; i < signalNames.length; i++) {
      const name = signalNames[i]!;
      signalColors.add(lookColor[name]);
      signalColors.add(lookTint[name].ink);
    }
    let bodyBlockCount = 0;
    let bodyArea = 0;
    let emphasizedArea = 0;
    for (let i = 0; i < contentBlocks.length; i++) {
      const b = contentBlocks[i]!;
      if (b.isHeading || b.size >= 20) continue;
      bodyBlockCount++;
      const lines = b.lines;
      for (let j = 0; j < lines.length; j++) {
        const line = lines[j]!;
        const area = (line.width ?? 0) * (line.height ?? line.size);
        bodyArea += area;
        if (line.bold || signalColors.has(line.color)) emphasizedArea += area;
      }
    }
    if (bodyBlockCount >= 3 && bodyArea > 0 && emphasizedArea / bodyArea > 0.5) {
      findings.push({
        rule: "hierarchy-emphasis-dilution",
        severity: "warning",
        detail: `${Math.round((emphasizedArea / bodyArea) * 100)}% of body text area is bold or signal-colored (limit <= 50%), flattening focal emphasis`,
      });
    }
  }

  return findings;
}
