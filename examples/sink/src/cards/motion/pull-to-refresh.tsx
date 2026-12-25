// A list to pull down. It resists more the further it goes.
import { choice, feature, IconButton, list, number, Pad, rubberBand, springFields, springPlace, springStep, springTo, Surface, text, Text, type Drawing, type SpringPoint } from "doomed";
import { Column, Ends } from "../../components/parts";
import { glyph } from "../../icons";

const FAR: Record<string, string> = { "Café Lumen": "120 m", "Tram 28 stop": "240 m", "Jardim da Estrela": "450 m", "Feira da Ladra": "80 m", "LX Factory": "300 m", "Mercado de Campo de Ourique": "520 m" };
const FRESH = Object.keys(FAR).slice(3);
const VIEW = { width: 290, height: 138 };
const PULL = 44;

export const PullToRefresh = feature("motion-pull", {
  state: { rows: { ...list(text()), first: Object.keys(FAR).slice(0, 3) }, phase: choice(["idle", "ready", "refreshing"]), count: number(0), turn: number(0), ...springFields() },
  actions: {
    pull: { input: { by: number() }, run: (s, { by }) => { springPlace(s, 0, rubberBand(Math.max(0, by), VIEW.height)); s.phase = s.y >= PULL ? "ready" : "idle"; } },
    release: { run: (s) => { if (s.phase === "ready") refresh(s); else springTo(s, 0, 0); } },
    refresh: { run: (s) => refresh(s) },
  },
  timers: {
    spring: { every: (s) => (s.moving ? "frame" : null), run: (s, { now }) => void springStep(s, now, 260, 28) },
    turn: { every: (s) => (s.phase === "refreshing" ? "frame" : null), run: (s) => { s.turn += 0.15; } },
    load: {
      every: (s) => (s.phase === "refreshing" ? 900 : null),
      run: (s) => {
        const next = FRESH[s.count++ % FRESH.length]!;
        s.rows = [next, ...s.rows.filter((name) => name !== next)].slice(0, 3);
        s.phase = "idle";
        springTo(s, 0, 0);
      },
    },
  },
  view: (s, a) => {
    const part = Math.min(1, s.y / PULL);
    const ring = (Math.PI * 1.6 * part) || 0.01;
    const shapes: Drawing[] = [
      { box: true, x: 0, y: 0, ...VIEW, color: "surfaceHigh" },
      { points: Array.from({ length: 16 }, (_, i) => [16 + Math.cos(s.turn + (i / 15) * ring) * 6, 22 + Math.sin(s.turn + (i / 15) * ring) * 6]).flat(), stroke: 2, color: "muted" },
      { x: 32, y: 14, text: s.phase === "refreshing" ? "Refreshing" : s.phase === "ready" ? "Release to refresh" : s.count ? "Updated just now" : "Updated 4 min ago", size: "xs", color: "muted" },
      { box: true, x: 0, y: s.y, width: VIEW.width, height: VIEW.height + 20, radius: 12, color: "surface", border: "border" },
      { box: true, x: VIEW.width / 2 - 16, y: s.y + 8, width: 32, height: 4, radius: 2, color: "borderStrong" },
      ...s.rows.flatMap((name, i): Drawing[] => [
        ...glyph("map-pin-fill", 14, s.y + 28 + i * 40, 16, "accent"),
        { x: 38, y: s.y + 27 + i * 40, text: name, size: "sm", bold: true, color: "text" },
        { x: VIEW.width - 14, y: s.y + 28 + i * 40, text: FAR[name]!, size: "xs", mono: true, align: "end", color: "muted" },
        ...(i ? [{ points: [14, s.y + 18 + i * 40, VIEW.width - 14, s.y + 18 + i * 40], stroke: 1, color: "border" as const }] : []),
      ]),
    ];
    return (
      <Column maxWidth={VIEW.width}>
        <Surface color="surfaceHigh" padding="none">
          <Surface color="surfaceHigh" border="none" padding="sm"><Ends start={<Text size="sm" weight="bold">Nearby</Text>} end={<IconButton id="nearby-refresh" icon="arrow-clockwise" label="Refresh" disabled={s.phase === "refreshing"} onPress={() => a.refresh()} />} /></Surface>
          <Pad id="nearby" label={`Nearby: ${s.rows.join(", ")}`} {...VIEW} shapes={shapes} onMove={({ dy }) => { if (s.phase !== "refreshing") a.pull({ by: dy }); }} onEnd={() => { if (s.phase !== "refreshing") a.release(); }} />
        </Surface>
      </Column>
    );
  },
});

function refresh(s: SpringPoint & { phase: "idle" | "ready" | "refreshing" }): void {
  s.phase = "refreshing";
  springTo(s, 0, PULL);
}
