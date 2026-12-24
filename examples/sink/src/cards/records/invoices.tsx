// 1,269 invoices, six at a time.
import { feature, number, Pagination, Stack, Surface, Text } from "doomed";
import { Ends, Row, TwoLines } from "../../components/parts";

const COUNT = 1269;
const PER_PAGE = 6;
const PAGES = Math.ceil(COUNT / PER_PAGE);
const CUSTOMERS = ["Northwind", "Acme Corp", "Globex", "Initech", "Umbrella", "Hooli", "Stark & Co", "Wayne Ent.", "Soylent", "Tyrell", "Cyberdyne"];
const STATUSES = [["Paid", "success"], ["Paid", "success"], ["Paid", "success"], ["Due", "muted"], ["Overdue", "danger"]] as const;
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export const Invoices = feature("collections-invoice-pages", {
  state: { page: number(4) },
  actions: { go: { input: { page: number() }, run: (s, { page }) => { s.page = Math.max(1, Math.min(PAGES, page)); } } },
  checks: { "the page exists": (s) => s.page >= 1 && s.page <= PAGES },
  view: (s, a) => {
    const first = (s.page - 1) * PER_PAGE;
    const count = Math.min(PER_PAGE, COUNT - first);
    return (
      <Stack gap="md">
        <Ends start={<Text size="md" weight="bold">Invoices</Text>} end={<Text size="xs" color="muted">{`${first + 1}–${first + count} of ${COUNT.toLocaleString("en-US")}`}</Text>} />
        <Surface key={String(s.page)} padding="none" border="none" shadow="md">
          <Stack divided gap="none" label={`Invoices, page ${s.page}`} motion="effects">
            {Array.from({ length: count }, (_, offset) => {
              const i = first + offset;
              const [status, color] = STATUSES[(i * 3 + s.page) % STATUSES.length]!;
              return (
                <Row key={String(i)}><Ends
                  start={<TwoLines title={CUSTOMERS[(i * 7) % CUSTOMERS.length]!} detail={`INV-${String(24180 - i).padStart(5, "0")}`} mono />}
                  end={<Stack gap="none" align="end"><Text size="sm" mono>{dollars.format(120 + ((i * 937) % 4800))}</Text><Text size="xs" color={color}>{status}</Text></Stack>}
                /></Row>
              );
            })}
          </Stack>
        </Surface>
        <Text size="xs" color="muted" role="status" align="center">{`Page ${s.page} of ${PAGES}`}</Text>
        <Stack align="center"><Pagination id="invoice-pages" label="Invoice pages" page={s.page} totalPages={PAGES} siblings={0} onPageChange={(page) => a.go({ page })} /></Stack>
      </Stack>
    );
  },
});
