// Wi-Fi and Bluetooth: two rows with a switch each.
import { feature, flag, Stack, Surface, Switch } from "doomed";
import { IconTile, TwoLines } from "../../components/parts";

export const Radios = feature("reference-switches", {
  state: { wifi: flag(true), bluetooth: flag(false) },
  actions: {
    setWifi: { input: { on: flag() }, run: (s, { on }) => { s.wifi = on; } },
    setBluetooth: { input: { on: flag() }, run: (s, { on }) => { s.bluetooth = on; } },
  },
  view: (s, a) => (
    <Surface color="surfaceHigh" border="none" radius="md" padding="md">
      <Stack divided gap="sm">
        <Stack
          direction="row"
          align="center"
          start={<Stack direction="row" gap="sm" align="center"><IconTile name="wifi-high-fill" size={34} fill={0x2f7fd0} color={0xffffff} /><TwoLines title="Wi-Fi" detail="Studio 5G" /></Stack>}
          end={<Switch bare color="success" label="Wi-Fi" checked={s.wifi} onChange={(on) => a.setWifi({ on })} />}
        />
        <Stack
          direction="row"
          align="center"
          start={<Stack direction="row" gap="sm" align="center"><IconTile name="bluetooth-fill" size={34} fill={0x4460c9} color={0xffffff} /><TwoLines title="Bluetooth" detail="AirPods Pro" /></Stack>}
          end={<Switch bare color="success" label="Bluetooth" checked={s.bluetooth} onChange={(on) => a.setBluetooth({ on })} />}
        />
      </Stack>
    </Surface>
  ),
});
