// Pure dispatcher rendering the active Storybook canvas for any storyId.
import type { Signal } from "doomed";
import { BentoStory } from "./BentoStory";
import { DataStory } from "./DataStories";
import { FormStory } from "./FormStories";
import { FoundationsStory } from "./FoundationsStories";
import { OverlayStory } from "./OverlayStories";

const FOUNDATION_IDS = new Set([
  "typography-icons",
  "surfaces-layout",
  "press-inputs",
  "canvas-gestures",
  "behaviors-interaction",
]);

const FORM_IDS = new Set([
  "select-combobox",
  "field-autocomplete",
  "otp-date-time",
  "tags-color",
  "radio-checkbox",
  "switch-toggle",
  "sliders-rating",
  "calendar-datepicker",
  "file-cropper",
]);

const OVERLAY_IDS = new Set([
  "tabs-disclosure",
  "menubar-toolbar",
  "dialogs-alerts",
  "drawer-modal",
  "popovers-hover",
  "menus",
  "nav-flows",
  "toasts",
]);

export function StoryCanvas({
  storyId,
  preset,
  disabled,
  multi,
  orientation,
  tone,
  s,
  a,
  onLog,
}: {
  storyId: string;
  preset: string;
  disabled: boolean;
  multi: boolean;
  orientation: "horizontal" | "vertical";
  tone: Signal;
  s: any;
  a: any;
  onLog: (event: string) => void;
}) {
  const shared = { storyId, preset, disabled, multi, orientation, tone, s, a };
  if (storyId === "bento-layout") return <BentoStory {...shared} />;
  if (FOUNDATION_IDS.has(storyId)) return <FoundationsStory {...shared} />;
  if (FORM_IDS.has(storyId)) return <FormStory {...shared} />;
  if (OVERLAY_IDS.has(storyId)) return <OverlayStory {...shared} onLog={onLog} />;
  return <DataStory {...shared} />;
}
