// Pure shared playground shell component (sidebar layer navigation + header).
import { Badge, Divider, Icon, Press, Stack, Surface, Text, type Node } from "doomed";

const NAV_ITEMS = [
  { path: "/", label: "1. Foundations", badge: "L1" },
  { path: "/behaviors", label: "2. Behaviors", badge: "L2" },
  { path: "/controls", label: "3A. Controls & Kit", badge: "L3" },
  { path: "/overlays", label: "3B. Overlays & Menus", badge: "L3" },
  { path: "/data", label: "3C. Data & Lists", badge: "L3" },
  { path: "/architecture", label: "4–5. Features & Screens", badge: "L4–5" },
] as const;

export function PlaygroundShell({
  currentPath,
  layerBadge,
  title,
  subtitle,
  onNavigate,
  onOpenPalette,
  onCycleTheme,
  themeLabel,
  children,
}: {
  currentPath: string;
  layerBadge: string;
  title: string;
  subtitle: string;
  onNavigate: (path: string) => void;
  onOpenPalette: () => void;
  onCycleTheme: () => void;
  themeLabel: string;
  children: Node;
}) {
  const isActive = (p: string) => (p === "/" ? currentPath === "/" : currentPath.startsWith(p));
  return (
    <Stack direction="row" gap="md" width="fill" height="fill">
      <Surface color="surfaceLow" padding="sm" width="sidebar" label="Layer Navigation">
        <Stack gap="sm" height="fill">
          <Stack direction="row" gap="xs" align="center">
            <Icon name="board" size={16} color="accent" />
            <Text size="md" weight="bold">Doomed Playground</Text>
          </Stack>
          <Text size="xs" color="muted">Foundations → Screens</Text>
          <Divider />
          <Stack gap="xs">
            {NAV_ITEMS.map((item) => (
              <Press
                key={item.path}
                id={`nav-${item.badge.toLowerCase()}-${item.path.replaceAll("/", "_")}`}
                label={item.label}
                variant={isActive(item.path) ? "solid" : "ghost"}
                color={isActive(item.path) ? "accent" : undefined}
                selected={isActive(item.path)}
                onPress={() => onNavigate(item.path)}
              >
                <Stack direction="row" gap="xs" align="center">
                  <Text size="xs" mono color={isActive(item.path) ? undefined : "muted"}>{item.badge}</Text>
                  <Text size="sm">{item.label}</Text>
                </Stack>
              </Press>
            ))}
          </Stack>
          <Divider />
          <Stack gap="xs">
            <Press id="shell-cmdk" label="Command Palette (⌘K)" variant="outline" onPress={onOpenPalette} />
            <Press id="shell-theme" label={`Theme: ${themeLabel}`} variant="ghost" onPress={onCycleTheme}>
              <Stack direction="row" gap="xs" align="center">
                <Icon name="sun" size={16} color="muted" />
                <Text size="sm">{`Theme: ${themeLabel}`}</Text>
              </Stack>
            </Press>
          </Stack>
        </Stack>
      </Surface>

      <Stack gap="md" width="fill">
        <Stack direction="row" gap="sm" align="center">
          <Badge label={layerBadge} color="accent" />
          <Text size="xl" role="heading">{title}</Text>
        </Stack>
        <Text size="sm" color="muted">{subtitle}</Text>
        <Divider />
        {children}
      </Stack>
    </Stack>
  );
}
