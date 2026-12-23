import { Press, Stack, Text } from "doomed";
import { money } from "./money";

interface Product {
  name: string;
  price: number;
  stock: number;
}

export const ProductRow = (p: { product: Product; favorite: boolean; canAdd: boolean; onAdd: () => void; onFavorite: () => void }) => (
  <Stack label={p.product.name} direction="row" spread>
    <Text>{p.product.name}</Text>
    {p.product.stock === 0 && <Text color="muted">Sold out</Text>}
    <Text color="muted">{money(p.product.price)}</Text>
    <Press label={`${p.favorite ? "Unfavorite" : "Favorite"} ${p.product.name}`} selected={p.favorite} onPress={p.onFavorite}>Favorite</Press>
    <Press label={`Add ${p.product.name}`} disabled={!p.canAdd} onPress={p.onAdd}>Add</Press>
  </Stack>
);

export const CartLine = (p: { line: Product & { quantity: number }; locked: boolean; onLess: () => void; onMore: () => void }) => {
  const { name, price, stock, quantity } = p.line;
  return (
    <Stack label={`Cart ${name}`} direction="row" spread>
      <Text>{name}</Text>
      <Text color="muted">{`${quantity} × ${money(price)} = ${money(price * quantity)}`}</Text>
      {quantity > stock && <Text color="danger">{`Only ${stock} left`}</Text>}
      <Press label={`Less ${name}`} disabled={p.locked} onPress={p.onLess}>Less</Press>
      <Press label={`More ${name}`} disabled={p.locked || quantity >= stock} onPress={p.onMore}>More</Press>
    </Stack>
  );
};

/** Something that went wrong, and the button that tries it again. */
export const Problem = (p: { text: string; correction: string; disabled?: boolean; onPress: () => void }) => (
  <Stack direction="row">
    <Text role="alert" color="danger">{p.text}</Text>
    <Press label={p.correction} disabled={p.disabled} onPress={p.onPress} />
  </Stack>
);
