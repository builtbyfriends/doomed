// Orders that open to show what was in them.
import { Divider, feature, Icon, list, Press, Stack, Surface, Text, text } from "doomed";
import { Column, Ends } from "../../components/parts";

const ORDERS = [
  { id: "4821", date: "Nov 14", status: "Delivered", lines: [["Ceramic pour-over", 1, 38], ["Paper filters", 2, 7.5], ["Single-origin, 250 g", 1, 19]] },
  { id: "4790", date: "Oct 30", status: "Delivered", lines: [["Gooseneck kettle", 1, 64], ["Descaler", 1, 9]] },
  { id: "4702", date: "Oct 3", status: "Refunded", lines: [["Burr grinder", 1, 129]] },
  { id: "4655", date: "Sep 12", status: "Delivered", lines: [["Glass carafe", 1, 24], ["Cork coasters", 4, 3]] },
] as const;
const money = (amount: number) => `$${amount.toFixed(2)}`;

export const Receipts = feature("overlays-receipt", {
  state: { open: { ...list(text()), first: ["4821"] } },
  actions: { toggle: { input: { id: text() }, run: (s, { id }) => { s.open = s.open.includes(id) ? s.open.filter((other) => other !== id) : [...s.open, id]; } } },
  view: (s, a) => (
    <Column maxWidth={284} gap="xs">
      <Text size="sm" color="muted">Orders</Text>
      <Stack gap="xs" motion="spatial">
        {ORDERS.map(({ id, date, status, lines }) => {
          const open = s.open.includes(id);
          const subtotal = lines.reduce((sum, [, count, price]) => sum + count * price, 0);
          const sums = [["Subtotal", subtotal], ["Tax", subtotal * 0.08]] as const;
          return (
            <Surface key={id} padding="sm" border="none" shadow="sm">
              <Stack gap="xs">
                <Press id={`order-${id}`} label={`Order #${id}`} variant="ghost" flush width="fill" a11y={{ expanded: open, controls: `order-${id}-lines` }} onPress={() => a.toggle({ id })}>
                  <Ends
                    start={<Stack gap="none"><Text size="sm" weight="medium">{`Order #${id}`}</Text><Text size="xs" color="muted">{`${date} · `}<Text color={status === "Refunded" ? "danger" : "muted"}>{status}</Text></Text></Stack>}
                    end={<Stack direction="row" gap="sm" align="center"><Text size="sm" weight="bold">{money(subtotal * 1.08)}</Text><Icon name={open ? "caret-up" : "caret-down"} size={12} color="muted" /></Stack>}
                  />
                </Press>
                {open && (
                  <Stack id={`order-${id}-lines`} gap="xs" motion="effects">
                    <Divider />
                    {lines.map(([item, count, price]) => <Ends key={item} start={<Text size="xs">{count > 1 ? `${item} × ${count}` : item}</Text>} end={<Text size="xs">{money(count * price)}</Text>} />)}
                    <Divider />
                    {sums.map(([label, sum]) => <Ends key={label} start={<Text size="xs" color="muted">{label}</Text>} end={<Text size="xs" color="muted">{money(sum)}</Text>} />)}
                    <Ends start={<Text size="xs" weight="bold">Total</Text>} end={<Text size="xs" weight="bold">{money(subtotal * 1.08)}</Text>} />
                  </Stack>
                )}
              </Stack>
            </Surface>
          );
        })}
      </Stack>
    </Column>
  ),
});
