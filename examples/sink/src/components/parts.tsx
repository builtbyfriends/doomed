// Small pieces that many cards use.
import { Canvas, Icon, Press, Stack, Surface, Text, type CanvasColor, type Ink, type Node, type Signal } from "doomed";
import { glyph, type SinkIcon } from "../icons";

/** An icon on a colored square. */
export function IconTile({ name, size = 30, fill = "control", color = "text", round = false }: { key?: string; name: SinkIcon; size?: number; fill?: CanvasColor; color?: CanvasColor; round?: boolean }) {
  const inner = Math.round(size * 0.54);
  const at = (size - inner) / 2;
  return (
    <Canvas
      plain
      label={name}
      width={size}
      height={size}
      shapes={[{ box: true, x: 0, y: 0, width: size, height: size, radius: round ? size / 2 : Math.round(size * 0.3), color: fill }, ...glyph(name, at, at, inner, color)]}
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
  color?: Signal;
  onPress: () => void;
}) {
  return (
    <Press id={id} label={label} compact variant={on ? "solid" : outline ? "outline" : "ghost"} color={on ? undefined : color} disabled={disabled} a11y={on ? { checked: true } : undefined} onPress={onPress}>
      <Icon name={icon} size={16} />
    </Press>
  );
}

/** An icon and a text next to each other. */
export function Labeled({ icon, children, color, size = "sm", weight }: { key?: string; icon: SinkIcon; children: string; color?: Ink; size?: "xs" | "sm" | "md"; weight?: "regular" | "medium" | "bold" }) {
  return (
    <Stack direction="row" gap="xs" align="center">
      <Icon name={icon} size={16} color={color} />
      <Text size={size} color={color} weight={weight}>{children}</Text>
    </Stack>
  );
}

/** A title with a smaller line below it. */
export function TwoLines({ title, detail, mono = false }: { key?: string; title: string; detail: string; mono?: boolean }) {
  return (
    <Stack gap="none">
      <Text size="sm" weight="medium" truncate>{title}</Text>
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

/** What is at the start and at the end of a row. */
export function Ends({ start, end }: { key?: string; start?: Node; end?: Node }) {
  return <Stack direction="row" gap="sm" align="center" start={start} end={end} />;
}

/** The name of a field, with an error or a note at the end of the line. */
export function FieldTop({ label, error, note }: { key?: string; label: string; error?: string; note?: string }) {
  return <Ends start={<Text size="sm" weight="medium">{label}</Text>} end={error ? <Text size="xs" color="danger" role="alert">{error}</Text> : <Text size="xs" color="muted">{note ?? ""}</Text>} />;
}

/** A text field in a frame with an icon, and room for a button. */
export function Framed({ icon, children, end }: { key?: string; icon?: SinkIcon; children?: Node; end?: Node }) {
  return (
    <Surface border="strong" radius="md" padding="xs">
      <Stack direction="row" gap="xs" align="center">
        {icon && <Icon name={icon} color="muted" />}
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
  color,
  wide = false,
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
  compact?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Press id={id} label={label} variant={variant} color={color} compact={compact} width={wide ? "fill" : undefined} disabled={disabled} onPress={() => onPress()}>
      <Stack align="center">
        <Stack direction="row" gap="xs" align="center">
          {icon && <Icon name={icon} size={16} />}
          <Text size="sm" weight="medium">{says}</Text>
        </Stack>
      </Stack>
    </Press>
  );
}

/** A white panel on a card, only as wide as `maxWidth`, in the middle. */
export function Panel({ children, maxWidth = 270, padding = "sm", label, palette }: { key?: string; children?: Node; maxWidth?: number; padding?: "none" | "xs" | "sm" | "md"; label?: string; palette?: string }) {
  return (
    <Stack align="center">
      <Stack maxWidth={maxWidth} width="fill">
        <Surface label={label} palette={palette} padding={padding} radius="lg" shadow="sm">{children}</Surface>
      </Stack>
    </Stack>
  );
}

/** The first letters of a name on a circle. */
export function Initials({ of, size = 32, fill = "control", color = "text" }: { key?: string; of: string; size?: number; fill?: CanvasColor; color?: CanvasColor }) {
  const letters = of.split(" ").map((word) => word[0]).join("").slice(0, 2).toUpperCase();
  return (
    <Canvas
      plain
      label={of}
      width={size}
      height={size}
      shapes={[{ circle: true, x: size / 2, y: size / 2, radius: size / 2, color: fill }, { x: size / 2, y: size / 2 - 8, text: letters, size: "xs", bold: true, align: "center", color }]}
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
