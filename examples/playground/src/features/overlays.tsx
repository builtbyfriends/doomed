// Layer 3B feature: Overlays, Menus, Navigation, Disclosure, Dialog/Modal/Drawer, Popover/Tooltip, Toaster.
import {
  Accordion,
  Card,
  Collapsible,
  ContextMenu,
  Dialog,
  Drawer,
  feature,
  flag,
  list,
  Menu,
  Modal,
  Popover,
  Press,
  record,
  Stack,
  Surface,
  Tabs,
  Text,
  text,
  Toast,
  Toaster,
  Tooltip,
} from "doomed";

const ToastRec = record({
  id: text(),
  message: text(),
  tone: text("success"),
});

export const Overlays = feature("overlays", {
  state: {
    modalOpen: flag(false),
    singleToastOpen: flag(false),
    accordionMulti: flag(false),
    lastMenuAction: text("None yet"),
    toasts: list(ToastRec),
  },
  actions: {
    openModal: { run: (s) => { s.modalOpen = true; } },
    closeModal: { run: (s) => { s.modalOpen = false; } },
    toggleSingleToast: { run: (s) => { s.singleToastOpen = !s.singleToastOpen; } },
    toggleAccMode: { run: (s) => { s.accordionMulti = !s.accordionMulti; } },
    recordMenu: { input: { label: text() }, run: (s, { label }) => { s.lastMenuAction = label; } },
    pushToast: {
      input: { message: text(), tone: text() },
      run: (s, { message, tone }, { uid }) => {
        s.toasts.push({ id: uid(), message, tone });
      },
    },
    dismissToast: {
      input: { id: text() },
      run: (s, { id }) => {
        s.toasts = s.toasts.filter((t) => t.id !== id);
      },
    },
  },
  view: (s, a) => (
    <Stack gap="md" label="Layer 3B Overlays">
      <Card title="Tabs (Roving Tablist)" subtitle="Use ArrowLeft/ArrowRight/Home/End keys across tabs; skips disabled tabs">
        <Tabs
          id="pg-tabs"
          label="Playground Tabs"
          defaultValue="overview"
          items={[
            { id: "overview", label: "Overview", content: <Text size="sm">Tabs collapse to a single Tab stop and expose WAI-ARIA tablist/tab/tabpanel roles.</Text> },
            { id: "api", label: "API", content: <Text size="sm" mono>Pure synchronous state transitions — zero useEffect timing bugs.</Text> },
            { id: "disabled", label: "Disabled", disabled: true, content: <Text size="sm">Unreachable</Text> },
          ]}
        />
      </Card>

      <Card title="Accordion & Collapsible" subtitle="Disclosure behavior in single or multiple expansion mode">
        <Stack gap="sm">
          <Press
            label={`Accordion Mode: ${s.accordionMulti ? "Multiple" : "Single"}`}
            variant="outline"
            compact
            onPress={() => a.toggleAccMode()}
          />
          <Accordion
            id="pg-accordion"
            multiple={s.accordionMulti}
            items={[
              {
                id: "replay",
                title: "How does replay work?",
                content: <Text size="sm">Every action and widget transition is a serializable entry in Engine.log.</Text>,
              },
              {
                id: "a11y",
                title: "How is accessibility verified?",
                content: <Text size="sm">auditFrame validates labels, contrast, overlaps, and WAI-ARIA parent/child patterns headlessly.</Text>,
              },
            ]}
          />
          <Collapsible id="pg-collapsible" label="Show Implementation Notes">
            <Text size="sm" color="muted">Zero React hooks or DOM timers — identical behavior on Native and Web.</Text>
          </Collapsible>
        </Stack>
      </Card>

      <Card title="Dialog, Modal, Drawer, Popover & Tooltip" subtitle="Focus trapping, Escape dismissal, focus recovery, and hover anchoring">
        <Stack direction="row" gap="sm" align="center">
          <Dialog id="pg-dialog" title="Confirm Action" trigger="Open Dialog">
            <Text size="sm">Self-managed Dialog powered by defineInteraction with automatic focus restoration.</Text>
          </Dialog>
          <Press label="Open Controlled Modal" variant="outline" onPress={() => a.openModal()} />
          <Drawer id="pg-drawer" title="Inspector Sheet" description="Slide-over drawer panel." trigger="Open Drawer" side="right">
            <Text size="sm">Press Escape or click outside to dismiss and restore focus.</Text>
          </Drawer>
          <Popover id="pg-popover" label="Anchored Info" trigger="Open Popover" placement="bottom-start">
            <Text size="sm">Positioned via computeAnchoredPosition (flip before shift).</Text>
          </Popover>
          <Tooltip id="pg-tooltip" content="Non-blocking hover tooltip">
            <Press id="pg-tip-btn" label="Hover for Tooltip" variant="ghost" onPress={() => {}} />
          </Tooltip>
        </Stack>

        <Modal
          open={s.modalOpen}
          title="Controlled Modal"
          onDismiss={() => a.closeModal()}
          footer={<Press label="Done" color="accent" onPress={() => a.closeModal()} />}
        >
          <Text size="sm">Controlled Modal owned by feature state with a custom footer slot.</Text>
        </Modal>
      </Card>

      <Card title="Menu, ContextMenu, Toast & Toaster Queue" subtitle="Dropdown menu, right-click anchorPoint menu, and stacked notifications">
        <Stack direction="row" gap="sm" align="center">
          <Menu
            id="pg-menu"
            label="Row Actions"
            items={[
              { id: "dup", label: "Duplicate", shortcut: "⌘D", onSelect: () => a.recordMenu({ label: "Menu: Duplicate" }) },
              { id: "share", label: "Copy Link", shortcut: "⌘C", onSelect: () => a.recordMenu({ label: "Menu: Copy Link" }) },
              { divider: true },
              { id: "del", label: "Delete Item", color: "danger", onSelect: () => a.recordMenu({ label: "Menu: Delete Item" }) },
            ]}
          />
          <ContextMenu
            id="pg-ctx"
            label="Context Actions"
            items={[
              { id: "inspect", label: "Inspect Node", onSelect: () => a.recordMenu({ label: "ContextMenu: Inspect Node" }) },
              { divider: true },
              { id: "reset", label: "Reset Card", color: "warning", onSelect: () => a.recordMenu({ label: "ContextMenu: Reset Card" }) },
            ]}
          >
            <Surface color="surfaceLow" padding="xs" border="strong" label="Right-Click Target">
              <Text size="sm">Right-click this box</Text>
            </Surface>
          </ContextMenu>
          <Text size="xs" mono color="muted">{`Last menu action: ${s.lastMenuAction}`}</Text>
        </Stack>

        <Stack direction="row" gap="xs" align="center">
          <Press label="Push Success Toast" color="success" compact onPress={() => a.pushToast({ message: "Deployment verified", tone: "success" })} />
          <Press label="Push Warning Toast" color="warning" compact onPress={() => a.pushToast({ message: "Offline outbox queued", tone: "warning" })} />
          <Press label="Toggle Standalone Toast" variant="outline" compact onPress={() => a.toggleSingleToast()} />
        </Stack>

        <Toast
          open={s.singleToastOpen}
          message="Standalone Toast active"
          color="info"
          onDismiss={() => a.toggleSingleToast()}
        />
        <Toaster
          id="pg-toaster"
          toasts={s.toasts.map((t) => ({ id: t.id, message: t.message, color: t.tone as any }))}
          onDismiss={(id) => a.dismissToast({ id })}
        />
      </Card>
    </Stack>
  ),
});
