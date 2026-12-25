// Album covers that slide under the pointer.
import { Carousel, feature, text } from "doomed";
import { coverShapes } from "../../components/Cover";
import { TwoLines } from "../../components/parts";

const RELEASES = [["Soft Machinery", "Lumen Ward", 200], ["Blue Hour Club", "Okra & Lime", 245], ["Northern Rooms", "Saga Holm", 165], ["Midnight Bakery", "The Pastry Saints", 40], ["Concrete Garden", "Juno Vale", 120], ["Heat Haze", "Marisol", 18], ["Second Summer", "Ferris Day", 85], ["Dial Tone Love", "Pip Arroyo", 350]] as const;

export const NewReleases = feature("collections-new-releases", {
  state: { played: text("") },
  actions: { play: { input: { title: text() }, run: (s, { title }) => { s.played = title; } } },
  view: (s, a) => (
    <Carousel
      id="releases"
      label="New releases"
      width={661}
      itemWidth={116}
      itemHeight={154}
      title={<TwoLines title="New this Friday" detail={s.played ? `Playing ${s.played}` : "8 albums from artists you follow"} />}
      slides={RELEASES.map(([title, artist, hue]) => ({
        id: title,
        label: `${title} by ${artist}`,
        draw: (x, y) => [...coverShapes(hue, x, y, 116, title), { x, y: y + 121, text: title, size: "xs", bold: "medium", color: "text" }, { x, y: y + 137, text: artist, size: "xs", color: "muted" }],
      }))}
      onSelect={(title) => a.play({ title })}
    />
  ),
});
