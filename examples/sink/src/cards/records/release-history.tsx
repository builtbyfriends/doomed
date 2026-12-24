// Releases on a line. Drag along it, or use the arrows.
import { type Drawing, feature, number, Pad, Stack, Surface, Text } from "doomed";
import { Action } from "../../components/parts";

const RELEASES = [
  { version: "3.0", date: "Mar 4", name: "The rewrite", summary: "A new sync engine and a sidebar you can collapse.", commits: 1204 },
  { version: "3.1", date: "Apr 15", name: "Shared links", summary: "Links remember the folder they were opened from.", commits: 318 },
  { version: "3.2", date: "Jun 2", name: "Search in files", summary: "Search matches what's inside a file, not only its name.", commits: 402 },
  { version: "3.3", date: "Jul 21", name: "Resumable uploads", summary: "Uploads pick up where they stopped after the network drops.", commits: 276 },
  { version: "3.4", date: "Sep 8", name: "Dark mode", summary: "Follows your system, with sharper avatars and icons.", commits: 189 },
  { version: "3.5", date: "Nov 12", name: "Offline drafts", summary: "Write without a connection. Drafts sync when you're back.", commits: 441 },
  { version: "3.6", date: "Jan 20", name: "Comments", summary: "Threads on any line, with mentions and email replies.", commits: 97 },
];
const LATEST = 5;
const VIEW = { width: 630, height: 64 };
const STEP = VIEW.width / RELEASES.length;
const place = (i: number) => (i + 0.5) * STEP;

export const ReleaseHistory = feature("collections-release-history", {
  state: { at: number(LATEST) },
  actions: { select: { input: { at: number() }, run: (s, { at }) => { s.at = Math.max(0, Math.min(RELEASES.length - 1, at)); } } },
  checks: { "the release exists": (s) => RELEASES[s.at] !== undefined },
  view: (s, a) => {
    const release = RELEASES[s.at]!;
    const shapes: Drawing[] = [
      { points: [place(0), 14, place(LATEST), 14], stroke: 2, color: "text" },
      { points: [place(LATEST), 14, place(RELEASES.length - 1), 14], stroke: 2, color: "borderStrong" },
      ...RELEASES.flatMap(({ version, date }, i): Drawing[] => [
        ...(i === s.at ? [{ circle: true as const, x: place(i), y: 14, radius: 11, color: "accent" as const, alpha: 0.25 }] : []),
        { circle: true, x: place(i), y: 14, radius: i === s.at ? 7 : 5, color: i === s.at ? "accent" : i <= LATEST ? "text" : "surface", border: i === s.at ? "accent" : i <= LATEST ? "text" : "borderStrong", borderWidth: 2 },
        { x: place(i), y: 30, text: version, size: "xs", bold: i === s.at, align: "center", color: "text" },
        { x: place(i), y: 46, text: date, size: "xs", align: "center", color: "muted" },
      ]),
    ];
    const select = ({ x }: { x: number }) => { const at = Math.floor(x / STEP); if (at !== s.at) a.select({ at }); };
    return (
      <Stack gap="md">
        <Surface padding="md" border="none" shadow="sm">
          <Stack gap="xs">
            <Stack direction="row" gap="sm" align="center" end={s.at !== LATEST && <Action compact variant="ghost" label="Jump to latest" onPress={() => a.select({ at: LATEST })} />}>
              <Text size="sm" mono>{`v${release.version}`}</Text>
              <Surface color={s.at === LATEST ? "accent" : "control"} radius="full" padding="xs"><Text size="xs" role="status">{s.at === LATEST ? "Latest" : s.at > LATEST ? "Planned" : "Shipped"}</Text></Surface>
            </Stack>
            <Text size="md" weight="bold">{release.name}</Text>
            <Text size="sm" color="muted">{release.summary}</Text>
            <Text size="xs" mono color="muted">{`${release.date} · ${release.commits.toLocaleString("en-US")} commits`}</Text>
          </Stack>
        </Surface>
        <Pad
          id="releases-line"
          label="Releases"
          {...VIEW}
          shapes={shapes}
          parts={RELEASES.map(({ version, date }, i) => ({ id: String(i), label: `Version ${version}, ${date}`, x: i * STEP, y: 0, width: STEP, height: VIEW.height, radius: "md", a11y: { role: "tab", selected: i === s.at } }))}
          partsRole="tablist"
          activePart={String(s.at)}
          onPartFocus={(part) => a.select({ at: Number(part) })}
          onStart={select}
          onMove={select}
        />
      </Stack>
    );
  },
});
