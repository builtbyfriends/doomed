// Keys in rows of different lengths. An arrow goes to the key that is nearest in its direction.
import { feature, Icon, Kbd, Press, spatialMove, type SpatialDirection, Stack, Text, text } from "doomed";

const ROWS = ["QWERTZUIOP", "ASDFGHJKLÖ", "YXCVBNM⌫"];
const KEYS = ROWS.flatMap((row, i) => [...row].map((id, j) => ({ id, x: i * 0.35 + j + (i === 2 ? 0.8 : 0), y: i, width: 0.9, height: 0.9 })));

export const Keyboard = feature("language-keyboard", {
  state: { typed: text("Grüß"), at: text("Q") },
  actions: {
    press: { input: { id: text() }, run: (s, { id }) => { s.at = id; s.typed = id === "⌫" ? s.typed.slice(0, -1) : (s.typed.length >= 12 ? "" : s.typed) + id.toLowerCase(); } },
    move: { input: { from: text(), way: text() }, run: (s, { from, way }) => { s.at = spatialMove(from, way as SpatialDirection, KEYS) ?? s.at; } },
  },
  view: (s, a) => (
    <Stack gap="sm" align="center">
      <Text size="xl" serif role="status">{s.typed}<Text color="accent">|</Text></Text>
      <Stack gap="xs" align="center" roving="both" active={`key-${s.at}`} label="QWERTZ keyboard">
        {ROWS.map((row) => (
          <Stack key={row} direction="row" gap="none">
            {[...row].map((id) => (
              <Press key={id} id={`key-${id}`} label={id === "⌫" ? "Backspace" : id} compact radius="sm" onPress={() => a.press({ id })} onKey={(e) => { const way = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" }[e.key]; if (!way) return; a.move({ from: id, way }); return true; }}>
                {id === "⌫" ? <Icon name="backspace" /> : <Text size="sm" mono>{id}</Text>}
              </Press>
            ))}
          </Stack>
        ))}
      </Stack>
      <Stack direction="row" gap="xs" align="center"><Text size="xs" color="muted">Focus</Text><Kbd>B</Kbd><Text size="xs" color="muted">and press</Text><Kbd>↑</Kbd></Stack>
    </Stack>
  ),
});
