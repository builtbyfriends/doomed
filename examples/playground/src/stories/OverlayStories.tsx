// Focused Layer 3 Overlays, Menus & Navigation Storybook canvases.
import {
  Accordion,
  AlertDialog,
  Breadcrumb,
  Carousel,
  Collapsible,
  ContextMenu,
  Dialog,
  Divider,
  Drawer,
  HoverCard,
  Menu,
  Menubar,
  Modal,
  NavigationMenu,
  Pagination,
  Popover,
  Press,
  Stack,
  Stepper,
  Surface,
  Tabs,
  Text,
  Toast,
  Toaster,
  Toolbar,
  Tooltip,
} from "doomed";
import type { StoryRenderProps } from "./FoundationsStories";

export function OverlayStory({ storyId, preset, multi, orientation, tone, s, a, onLog }: StoryRenderProps & { onLog: (e: string) => void }) {
  if (storyId === "tabs-disclosure") {
    const accMulti = multi || preset === "Multi Accordion";
    return (
      <Stack gap="md">
        <Tabs
          id="sb-tabs"
          label="Story Tabs"
          orientation={orientation}
          defaultValue="overview"
          items={[
            { id: "overview", label: "Overview", content: <Text size="sm">Tabs collapse to a single Tab stop and expose WAI-ARIA tablist/tab/tabpanel roles.</Text> },
            { id: "api", label: "API", content: <Text size="sm" mono>Pure synchronous state transitions — zero useEffect timing bugs.</Text> },
            { id: "disabled", label: "Disabled", disabled: true, content: <Text size="sm">Unreachable</Text> },
          ]}
          onChange={(id) => onLog(`Tabs.onChange("${id}")`)}
        />
        <Divider />
        <Accordion
          id="sb-accordion"
          multiple={accMulti}
          items={[
            { id: "replay", title: "How does replay work?", content: <Text size="sm">Every action and widget transition is a serializable entry in Engine.log.</Text> },
            { id: "a11y", title: "How is accessibility verified?", content: <Text size="sm">auditFrame and checkPattern validate labels, contrast, overlaps, and WAI-ARIA patterns headlessly.</Text> },
          ]}
        />
        <Collapsible id="sb-collapsible" label="Show Implementation Notes" onOpenChange={(v) => onLog(`Collapsible.open=${v}`)}>
          <Text size="sm" color="muted">Zero React hooks or DOM timers — identical behavior on Native and Web.</Text>
        </Collapsible>
      </Stack>
    );
  }

  if (storyId === "menubar-toolbar") {
    return (
      <Stack gap="md">
        <Menubar
          id="sb-menubar"
          label="App Menubar"
          menus={[
            { id: "file", label: "File", items: [{ id: "new", label: "New Doc", onSelect: () => onLog("Menubar: New Doc") }] },
            { id: "edit", label: "Edit", items: [{ id: "undo", label: "Undo Change", onSelect: () => onLog("Menubar: Undo Change") }] },
          ]}
        />
        <Divider />
        <NavigationMenu
          id="sb-navmenu"
          label="Site Links"
          items={[
            { id: "guides", label: "Guides", content: <Text size="xs">Deterministic 5-layer architecture guides.</Text> },
            { id: "changelog", label: "Changelog", onSelect: () => onLog("NavMenu: Changelog") },
          ]}
        />
        <Divider />
        <Toolbar id="sb-toolbar" label="Quick Tools" orientation={orientation}>
          <Press id="sb-tb-cut" label="Cut" compact variant="outline" onPress={() => onLog("Toolbar: Cut")} />
          <Press id="sb-tb-copy" label="Copy" compact variant="outline" onPress={() => onLog("Toolbar: Copy")} />
          <Press id="sb-tb-paste" label="Paste" compact variant="outline" onPress={() => onLog("Toolbar: Paste")} />
        </Toolbar>
      </Stack>
    );
  }

  if (storyId === "dialogs-alerts") {
    return (
      <Stack gap="md">
        <Stack direction="row" gap="md" align="center">
          <Dialog id="sb-dialog" title="Confirm Action" trigger="Open Dialog" onOpenChange={(v) => onLog(`Dialog.open=${v}`)}>
            <Text size="sm">Self-managed Dialog with focus trap, Escape dismissal, and automatic focus restoration.</Text>
          </Dialog>
          <AlertDialog
            id="sb-alertdialog"
            trigger="Delete Sandbox"
            title="Delete Sandbox?"
            description="Backdrop clicks are blocked until you explicitly confirm or cancel."
            confirmLabel="Confirm Delete"
            cancelLabel="Keep Sandbox"
            color={tone === "accent" ? "danger" : tone}
            onCancel={() => onLog("AlertDialog.onCancel()")}
            onConfirm={() => a.confirmAlert()}
          />
        </Stack>
        <Text size="xs" mono color="muted">{`AlertDialog status: ${s.lastAlert}`}</Text>
      </Stack>
    );
  }

  if (storyId === "drawer-modal") {
    return (
      <Stack gap="md">
        <Stack direction="row" gap="md" align="center">
          <Drawer id="sb-drawer" title="Inspector Sheet" description="Slide-over drawer panel." trigger="Open Drawer" side="right" onOpenChange={(v) => onLog(`Drawer.open=${v}`)}>
            <Text size="sm">Press Escape or click outside to dismiss and restore focus.</Text>
          </Drawer>
          <Press label="Open Controlled Modal" variant="outline" onPress={() => a.openModal()} />
        </Stack>
        <Modal
          open={s.modalOpen}
          title="Controlled Modal"
          onDismiss={() => a.closeModal()}
          footer={<Press label="Done" color="accent" onPress={() => a.closeModal()} />}
        >
          <Text size="sm">Controlled Modal owned by feature state with a custom footer slot.</Text>
        </Modal>
      </Stack>
    );
  }

  if (storyId === "popovers-hover") {
    return (
      <Stack direction="row" gap="md" align="center">
        <Popover id="sb-popover" label="Anchored Info" trigger="Open Popover" placement="bottom-start" onOpenChange={(v) => onLog(`Popover.open=${v}`)}>
          <Text size="sm">Positioned via computeAnchoredPosition (flip before shift).</Text>
        </Popover>
        <Tooltip id="sb-tooltip" content="Non-blocking hover tooltip">
          <Press id="sb-tip-btn" label="Hover for Tooltip" variant="outline" onPress={() => onLog("Tooltip trigger pressed")} />
        </Tooltip>
        <HoverCard id="sb-hovercard" label="Author Card" content={<Text size="xs">Ada Lovelace · Systems Architect</Text>}>
          <Press id="sb-hc-btn" label="@ada" variant="ghost" onPress={() => onLog("HoverCard trigger pressed")} />
        </HoverCard>
      </Stack>
    );
  }

  if (storyId === "menus") {
    return (
      <Stack direction="row" gap="lg" align="center">
        <Menu
          id="sb-menu"
          label="Row Actions"
          items={[
            { id: "dup", label: "Duplicate", shortcut: "⌘D", onSelect: () => onLog("Menu: Duplicate") },
            { id: "share", label: "Copy Link", shortcut: "⌘C", onSelect: () => onLog("Menu: Copy Link") },
            { divider: true },
            { id: "del", label: "Delete Item", color: "danger", onSelect: () => onLog("Menu: Delete Item") },
          ]}
        />
        <ContextMenu
          id="sb-ctx"
          label="Context Actions"
          items={[
            { id: "inspect", label: "Inspect Node", onSelect: () => onLog("ContextMenu: Inspect Node") },
            { divider: true },
            { id: "reset", label: "Reset Card", color: "warning", onSelect: () => onLog("ContextMenu: Reset Card") },
          ]}
        >
          <Surface color="surface" padding="sm" border="strong" label="Right-Click Target">
            <Text size="sm">Right-click this surface for ContextMenu</Text>
          </Surface>
        </ContextMenu>
      </Stack>
    );
  }

  if (storyId === "nav-flows") {
    const loop = multi || preset !== "Bounded Carousel";
    return (
      <Stack gap="md">
        <Stack direction="row" gap="lg" align="center">
          <Breadcrumb
            id="sb-crumb"
            items={[
              { label: "Workspace", onPress: () => onLog("Breadcrumb: Workspace") },
              { label: "Primitives", onPress: () => onLog("Breadcrumb: Primitives") },
              { label: "Navigation" },
            ]}
          />
          <Pagination id="sb-pager" page={s.page} totalPages={12} onPageChange={(p) => a.setPage({ p })} />
          <Text size="xs" mono color="muted">{`Page ${s.page}/12`}</Text>
        </Stack>
        <Divider />
        <Stack direction="row" gap="md" align="start">
          <Stepper
            id="sb-stepper"
            label="Release Wizard"
            step={s.step}
            onStepChange={(v) => a.setStep({ v })}
            steps={[
              { id: "build", title: "Build", content: <Text size="xs">Bundle Native + Web targets.</Text> },
              { id: "audit", title: "Audit", content: <Text size="xs">Verify auditFrame and checkPattern.</Text> },
              { id: "ship", title: "Ship", content: <Text size="xs">Publish signed release artifact.</Text> },
            ]}
          />
          <Carousel
            id="sb-carousel"
            label="Feature Highlights"
            loop={loop}
            onIndexChange={(idx) => onLog(`Carousel.slide=${idx + 1}`)}
            slides={[
              { id: "c1", label: "Slide 1", content: <Text size="xs">Slide 1: Deterministic Engine replay.</Text> },
              { id: "c2", label: "Slide 2", content: <Text size="xs">Slide 2: 50 accessible UI-SDK primitives.</Text> },
              { id: "c3", label: "Slide 3", content: <Text size="xs">Slide 3: Zero-DOM checkPattern() conformance.</Text> },
            ]}
          />
        </Stack>
      </Stack>
    );
  }

  // toasts
  return (
    <Stack gap="sm">
      <Stack direction="row" gap="xs" align="center">
        <Press label="Push Success Toast" color="success" compact onPress={() => a.pushToast({ message: "Deployment verified", tone: "success" })} />
        <Press label="Push Warning Toast" color="warning" compact onPress={() => a.pushToast({ message: "Offline outbox queued", tone: "warning" })} />
        <Press label="Toggle Standalone Toast" variant="outline" compact onPress={() => a.toggleSingleToast()} />
      </Stack>
      <Text size="xs" color="muted">{`Active queue size: ${s.toasts.length}`}</Text>
      <Toast open={s.singleToastOpen} message="Standalone Toast active" color="info" onDismiss={() => a.toggleSingleToast()} />
      <Toaster
        id="sb-toaster"
        toasts={s.toasts.map((t: any) => ({ id: t.id, message: t.message, color: t.tone }))}
        onDismiss={(id) => a.dismissToast({ id })}
      />
    </Stack>
  );
}
