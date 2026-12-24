// One choice from a list, with its price.
import { feature, Select, Text, text } from "doomed";
import { Column, Ends } from "../../components/parts";

const ROOMS = [
  { value: "king", name: "Deluxe king", note: "City view", price: 289 },
  { value: "twin", name: "Twin garden", note: "Ground floor", price: 264 },
  { value: "suite", name: "Junior suite", note: "Soaking tub", price: 412 },
  { value: "loft", name: "Family loft", note: "Sold out", price: 455, disabled: true },
];

export const RoomType = feature("forms-room-type", {
  state: { room: text("king") },
  actions: { choose: { input: { to: text() }, run: (s, { to }) => { s.room = to; } } },
  checks: { "the room is free": (s) => ROOMS.some(({ value, disabled }) => value === s.room && !disabled) },
  view: (s, a) => {
    const { price, note } = ROOMS.find(({ value }) => value === s.room)!;
    return (
      <Column maxWidth={280}>
        <Text size="sm" weight="medium">Room type</Text>
        <Select id="room" label="Room type" value={s.room} options={ROOMS.map(({ value, name, price, note, disabled }) => ({ value, label: `${name} · $${price}${disabled ? ` · ${note}` : ""}`, disabled }))} onChange={(to) => a.choose({ to })} />
        <Ends start={<Text size="sm" color="muted">{`2 nights · ${note}`}</Text>} end={<Text size="md" weight="bold" role="status">{`$${price * 2}`}</Text>} />
      </Column>
    );
  },
});
