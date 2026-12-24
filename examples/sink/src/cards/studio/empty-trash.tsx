// A button that asks for a second press. It gives up after 3 seconds or with Escape.
import { ConfirmPress, feature, flag, Press, Stack, Text } from "doomed";
import { IconTile, Labeled, Panel, TwoLines } from "../../components/parts";

const FILES = [
  { icon: "file-pdf-fill", name: "invoice-0923.pdf", size: "2.1 MB" },
  { icon: "image-fill", name: "IMG_4471.heic", size: "3.8 MB" },
] as const;

export const EmptyTrash = feature("studio-trash", {
  state: { emptied: flag(false) },
  actions: {
    empty: { run: (s, _, { ui }) => { s.emptied = true; ui.focus("Put back 38 items"); } },
    putBack: { run: (s, _, { ui }) => { s.emptied = false; ui.focus("Empty trash"); } },
  },
  view: (s, a) => (
    <Panel maxWidth={250}>
      <Stack gap="sm">
        <Stack direction="row" gap="sm" align="center">
          <IconTile name="trash-fill" soft color="danger" />
          <TwoLines title="Trash" detail={s.emptied ? "Nothing in here" : "38 items · 1.2 GB"} />
        </Stack>
        {!s.emptied && (
          <Stack gap="xs">
            {FILES.map(({ icon, name, size }) => (
              <Stack key={name} direction="row" align="center" start={<Labeled icon={icon} color="muted" mono size="xs">{name}</Labeled>} end={<Text size="xs" mono color="muted">{size}</Text>} />
            ))}
          </Stack>
        )}
        {s.emptied ? (
          <Press label="Put back 38 items" variant="outline" width="fill" onPress={() => a.putBack()}>
            <Labeled icon="arrow-counter-clockwise">Put back 38 items</Labeled>
          </Press>
        ) : (
          <ConfirmPress id="empty-trash" label="Empty trash" confirmLabel="Press again to empty" color="danger" width="fill" onConfirm={() => a.empty()} />
        )}
      </Stack>
    </Panel>
  ),
});
