// Layer 5: Declarative Storybook routes (Home default story + dynamic /story/:id deep links).
import { screen } from "doomed";
import { DEFAULT_STORY_ID, STORY_BY_ID } from "../stories/catalog";

export const HomeStoryScreen = screen("home-story", {
  path: "/",
  title: "Doomed Storybook",
  description: "Interactive Storybook workbench across all 5 Doomed layers and 50+ UI-SDK primitives.",
  view: () => null,
});

export const StoryDetailScreen = screen("story", {
  path: "/story/:id",
  title: ({ params }) => STORY_BY_ID[params.id ?? DEFAULT_STORY_ID]?.title ?? "Story",
  description: "Focused isolated component canvas with Controls, Actions, and A11y Docs addons.",
  view: () => null,
});

// Seamless redirects for saved sessions upgrading from the earlier gallery layout
export const LegacyControlsRedirect = screen("legacy-controls", { path: "/controls", guard: () => "/story/select-combobox", view: () => null });
export const LegacyFormsRedirect = screen("legacy-forms", { path: "/forms", guard: () => "/story/field-autocomplete", view: () => null });
export const LegacyOverlaysRedirect = screen("legacy-overlays", { path: "/overlays", guard: () => "/story/tabs-disclosure", view: () => null });
export const LegacyDataRedirect = screen("legacy-data", { path: "/data", guard: () => "/story/data-table", view: () => null });
export const LegacyBehaviorsRedirect = screen("legacy-behaviors", { path: "/behaviors", guard: () => "/story/behaviors-interaction", view: () => null });
