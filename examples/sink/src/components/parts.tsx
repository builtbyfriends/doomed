// Small pieces that many cards use.
import { Canvas, Icon, Press, Stack, Surface, Text, type CanvasColor, type Drawing, type Ink, type Node, type Signal } from "doomed";
import { glyph, type SinkIcon } from "../icons";

/** An icon on a colored square. With `soft`, the square is a light tint of the icon's color. */
export function IconTile({ name, size = 30, fill = "control", color = "text", round = false, soft = false }: { key?: string; name: SinkIcon; size?: number; fill?: CanvasColor; soft?: boolean; color?: CanvasColor; round?: boolean }) {
  const inner = Math.round(size * 0.54);
  const at = (size - inner) / 2;
  return (
    <Canvas
      plain
      label={name}
      width={size}
      height={size}
      shapes={[{ box: true, x: 0, y: 0, width: size, height: size, radius: round ? size / 2 : Math.round(size * 0.3), color: soft ? color : fill, alpha: soft ? 0.15 : 1 }, ...glyph(name, at, at, inner, color)]}
    />
  );
}

/** A button with only an icon. */
export function Tool({
  id,
  icon,
  label,
  on = false,
  disabled,
  outline = false,
  round = false,
  main = false,
  color,
  onPress,
}: {
  key?: string;
  id?: string;
  icon: SinkIcon;
  label: string;
  on?: boolean;
  disabled?: boolean;
  outline?: boolean;
  round?: boolean;
  /** The one button that the card is about. */
  main?: boolean;
  color?: Signal;
  onPress: () => void;
}) {
  return (
    <Press id={id} label={label} compact={!round} radius={round ? "full" : undefined} variant={on || main ? "solid" : outline ? "outline" : "ghost"} color={main ? "accent" : on ? undefined : color} disabled={disabled} a11y={on ? { checked: true } : undefined} onPress={onPress}>
      <Icon name={icon} size={16} />
    </Press>
  );
}

/** An icon and a text next to each other. */
export function Labeled({ icon, children, color, size = "sm", weight, mono, tint = color }: { key?: string; icon: SinkIcon; children: string; color?: Ink; tint?: Ink; mono?: boolean; size?: "xs" | "sm" | "md"; weight?: "regular" | "medium" | "bold" }) {
  return (
    <Stack direction="row" gap="xs" align="center">
      <Icon name={icon} size={16} color={tint} />
      <Text size={size} color={color} weight={weight} mono={mono}>{children}</Text>
    </Stack>
  );
}

/** A title with a smaller line below it. */
export function TwoLines({ title, detail, mono = false, monoTitle = false }: { key?: string; title: string; detail: string; mono?: boolean; monoTitle?: boolean }) {
  return (
    <Stack gap="none">
      <Text size="sm" weight="medium" mono={monoTitle} truncate>{title}</Text>
      <Text size="xs" color="muted" mono={mono} truncate>{detail}</Text>
    </Stack>
  );
}

/** Content in the middle of a card that isn't wider than `maxWidth`. */
export function Column({ children, maxWidth = 280, gap = "sm" }: { key?: string; children?: Node; maxWidth?: number; gap?: "none" | "xs" | "sm" | "md" }) {
  return (
    <Stack align="center">
      <Stack maxWidth={maxWidth} width="fill" gap={gap}>{children}</Stack>
    </Stack>
  );
}

/** A pin that points at (x, y) on a map, with an icon in it. */
export function mapPin(x: number, y: number, icon: SinkIcon, color: CanvasColor, ink: CanvasColor = 0xffffff): Drawing[] {
  return [
    { circle: true, x, y: y - 18, radius: 14, color: 0xffffff, shadow: "sm" },
    { points: [x - 10.5, y - 9, x, y + 2, x + 10.5, y - 9], stroke: 0, fill: 0xffffff },
    { points: [x - 8.5, y - 9.5, x, y - 0.5, x + 8.5, y - 9.5], stroke: 0, fill: color },
    { circle: true, x, y: y - 18, radius: 12, color },
    ...glyph(icon, x - 7, y - 25, 14, ink),
  ];
}

/** What is at the start and at the end of a row. */
export function Ends({ start, end }: { key?: string; start?: Node; end?: Node }) {
  return <Stack direction="row" gap="sm" align="center" start={start} end={end} />;
}

/** The name of a field, with an error or a note at the end of the line. */
export function FieldTop({ label, error, note }: { key?: string; label: string; error?: string; note?: string }) {
  return <Ends start={<Text size="sm" weight="medium">{label}</Text>} end={error ? <Text size="xs" color="danger" role="alert">{error}</Text> : <Text size="xs" color="muted">{note ?? ""}</Text>} />;
}

/** The space before an icon at the start of a field. */
function Inset({ children }: { key?: string; children?: Node }) {
  return <Surface color="surface" border="none" radius="sm" padding="xs">{children}</Surface>;
}

/** Large figures or a name, as in print. */
export function Display({ children, size = "lg", role }: { key?: string; children: string; size?: "lg" | "xl"; role?: "status" }) {
  return <Text size={size} serif role={role}>{children}</Text>;
}

/** Buttons for less and more with the number between them, in one frame. */
export function Stepper({ id, less, more, value, min, max, onStep }: { key?: string; id: string; less: string; more: string; value: number; min: number; max: number; onStep: (by: number) => void }) {
  return (
    <Surface radius="sm" padding="none">
      <Stack direction="row" gap="xs" align="center">
        <Tool id={`${id}-less`} icon="minus" label={less} disabled={value <= min} onPress={() => onStep(-1)} />
        <Text size="sm" weight="bold" role="status">{String(value)}</Text>
        <Tool id={`${id}-more`} icon="plus" label={more} disabled={value >= max} onPress={() => onStep(1)} />
      </Stack>
    </Surface>
  );
}

/** A text field in a frame with an icon, and room for a button. */
export function Framed({ icon, children, end }: { key?: string; icon?: SinkIcon; children?: Node; end?: Node }) {
  return (
    <Surface radius="sm" padding="none">
      <Stack direction="row" gap="none" align="center">
        {icon && <Inset><Icon name={icon} color="muted" /></Inset>}
        {children}
        {end}
      </Stack>
    </Surface>
  );
}

/** A button with an icon and its text in the middle. */
export function Action({
  id,
  icon,
  label,
  says = label,
  variant = "solid",
  color = variant === "solid" ? "accent" : undefined,
  wide = false,
  pill = false,
  start = false,
  compact,
  disabled,
  onPress,
}: {
  key?: string;
  id?: string;
  icon?: SinkIcon;
  label: string;
  /** What it shows, if that isn't its name. */
  says?: string;
  variant?: "default" | "ghost" | "solid" | "outline";
  color?: Signal;
  wide?: boolean;
  pill?: boolean;
  /** Its text is at the start, as in a field. */
  start?: boolean;
  compact?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Press id={id} label={label} variant={variant} color={color} compact={compact} radius={pill ? "full" : undefined} width={wide ? "fill" : undefined} disabled={disabled} onPress={() => onPress()}>
      <Stack align={start ? "start" : "center"}>
        <Stack direction="row" gap="xs" align="center">
          {icon && <Icon name={icon} size={16} />}
          <Text size="sm" weight="medium">{says}</Text>
        </Stack>
      </Stack>
    </Press>
  );
}

/** A white panel on a card, only as wide as `maxWidth`, in the middle. */
export function Panel({ children, maxWidth = 270, padding = "sm", label, palette }: { key?: string; children?: Node; maxWidth?: number; padding?: "none" | "xs" | "sm" | "md" | "lg"; label?: string; palette?: string }) {
  return (
    <Stack align="center">
      <Stack maxWidth={maxWidth} width="fill">
        <Surface label={label} palette={palette} padding={padding} radius="md" border="none" shadow="md">{children}</Surface>
      </Stack>
    </Stack>
  );
}

/** One key of a keyboard. */
export function Keycap({ children, color = "surface", ink = "muted", border = "border" }: { key?: string; children: string; color?: CanvasColor; ink?: CanvasColor; border?: CanvasColor }) {
  return (
    <Canvas
      plain
      label={children}
      width={20}
      height={20}
      shapes={[{ box: true, x: 0, y: 0, width: 20, height: 20, radius: 5, color, border }, { x: 10, y: 2, text: children, size: "xs", align: "center", color: ink }]}
    />
  );
}

/** A sentence with something to press or point at in the middle of it. It wraps like one text. */
export function Sentence({ before = "", children, after = "" }: { key?: string; before?: string; children?: Node; after?: string }) {
  const words = (part: string, name: string) => part.split(" ").filter(Boolean).map((word, i) => <Text key={`${name}${i}`} size="sm">{word}</Text>);
  return <Stack direction="row" gap="xs" align="center" label={`${before} … ${after}`}>{words(before, "b")}{children}{words(after, "a")}</Stack>;
}

/** Rows on a white panel, with a line between them. */
export function Rows({ children, label, shadow = "md" }: { key?: string; children?: Node; label?: string; shadow?: "sm" | "md" }) {
  return (
    <Surface label={label} padding="none" radius="md" border="none" shadow={shadow}>
      <Stack gap="none" divided>{children}</Stack>
    </Surface>
  );
}

/** One of the `Rows`. */
export function Row({ children, padding = "sm" }: { key?: string; children?: Node; padding?: "none" | "xs" | "sm" }) {
  return <Surface border="none" radius="md" padding={padding}>{children}</Surface>;
}

/** The first letters of a name on a circle. */
export function Initials({ of, size = 32, fill = "control", color = "text", dot }: { key?: string; of: string; size?: number; fill?: CanvasColor; color?: CanvasColor; dot?: CanvasColor }) {
  const letters = of.split(" ").map((word) => word[0]).join("").slice(0, 2).toUpperCase();
  return (
    <Canvas
      plain
      label={of}
      width={size}
      height={size}
      shapes={[{ circle: true, x: size / 2, y: size / 2, radius: size / 2, color: fill }, { x: size / 2, y: size / 2 - 8, text: letters, size: "xs", bold: true, align: "center", color }, ...(dot ? [{ circle: true as const, x: size - 7, y: size - 7, radius: 6, color: dot, border: "surfaceLow" as const, borderWidth: 2 }] : [])]}
    />
  );
}

/** The box of a checkbox, or the ring of a radio button, inside a row that is pressed as a whole. */
export function Mark({ on, round = false }: { key?: string; on: boolean | "mixed"; round?: boolean }) {
  const [color, border]: CanvasColor[] = on ? ["accent", "accent"] : ["surface", "borderStrong"];
  return (
    <Canvas
      plain
      label={on ? "On" : "Off"}
      width={16}
      height={16}
      shapes={[
        { box: true, x: 0, y: 0, width: 16, height: 16, radius: round ? 8 : 4, color, border, borderWidth: 1.5 },
        ...(!on ? [] : round ? [{ circle: true as const, x: 8, y: 8, radius: 3, color: "onAccent" as const }] : [{ points: on === "mixed" ? [4, 8, 12, 8] : [4, 8.5, 7, 11.5, 12, 5], stroke: 2, color: "onAccent" as const }]),
      ]}
    />
  );
}
