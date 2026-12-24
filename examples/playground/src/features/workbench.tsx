// Storybook Workbench controller feature: sidebar filter, live Controls knobs, Actions event log, and Copy JSX.
import { feature, flag, list, number, text } from "doomed";

const MAX_LOG = 18;

export const Workbench = feature("workbench", {
  state: {
    search: text(""),
    layerFilter: text("All"),
    preset: text("Default"),
    disabled: flag(false),
    multi: flag(false),
    orientation: text("horizontal"),
    tone: text("accent"),
    logSeq: number(0),
    actionLog: list(text()),
    copiedNotice: text(""),
  },
  actions: {
    setSearch: { input: { v: text() }, run: (s, { v }) => { s.search = v; } },
    setLayerFilter: { input: { v: text() }, run: (s, { v }) => { s.layerFilter = v; } },
    setPreset: {
      input: { v: text() },
      run: (s, { v }) => {
        s.preset = v;
        // Apply ergonomic knob defaults matching common Storybook preset names
        s.disabled = v === "Disabled";
        if (v === "Multi-Select" || v === "Multiple" || v === "Multi Accordion" || v === "Multi Listbox" || v === "Looping Carousel") {
          s.multi = true;
        } else if (v === "Single" || v === "Single Accordion" || v === "Single Select" || v === "Single Listbox" || v === "Bounded Carousel") {
          s.multi = false;
        }
        if (v === "Vertical" || v === "Vertical Toolbar" || v === "Vertical Split") s.orientation = "vertical";
        else if (v === "Horizontal" || v === "Horizontal Split") s.orientation = "horizontal";
      },
    },
    setDisabled: { input: { v: flag() }, run: (s, { v }) => { s.disabled = v; } },
    setMulti: { input: { v: flag() }, run: (s, { v }) => { s.multi = v; } },
    setOrientation: { input: { v: text() }, run: (s, { v }) => { s.orientation = v; } },
    setTone: { input: { v: text() }, run: (s, { v }) => { s.tone = v; } },
    log: {
      input: { event: text() },
      run: (s, { event }) => {
        s.logSeq++;
        const entry = `#${s.logSeq}  ${event}`;
        s.actionLog = [entry, ...s.actionLog].slice(0, MAX_LOG);
      },
    },
    clearLog: { run: (s) => { s.actionLog = []; s.logSeq = 0; } },
    resetKnobs: {
      run: (s) => {
        s.preset = "Default";
        s.disabled = false;
        s.multi = false;
        s.orientation = "horizontal";
        s.tone = "accent";
        s.copiedNotice = "";
      },
    },
    copyCode: {
      input: { code: text() },
      run: (s, { code }, { ui }) => {
        ui.copy(code);
        s.copiedNotice = "Copied JSX snippet to clipboard";
      },
    },
  },
  checks: {
    "action log stays bounded": (s) => s.actionLog.length <= MAX_LOG,
  },
  view: () => null,
});
