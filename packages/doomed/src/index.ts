/// <reference types="bun" />
// What an app imports from the framework.
import type { SyncCommand, SyncEvent } from "./messages";
import type {
  MacCodeSignatureInfo,
  MacKeychainBackend,
  MacKeychainConfig,
  MacKeychainDiagnostic,
  MacKeychainMode,
  MacKeychainPlan,
} from "./sync/keychain-macos";
import type { ExperimentalConfig } from "./flags";
import { Field as FieldComponent } from "./ui/kit";
import type { Field as FieldSchema } from "./ui/fields";
import type { Design, Fonts } from "./ui/tokens";
import type { AppWindow, CursorKind, FileChoice, InputEvent } from "./window";

export {
  allFlags,
  configureFlags,
  FLAG_INDEX,
  FLAG_KEYS,
  FLAG_REGISTRY,
  flagChannel,
  flagEnabled,
  flagSlotEnabled,
  flagState,
  onFlagsChange,
  UI_FLAGS,
  uiFlags,
  withFlags,
} from "./flags";
export type {
  ConfigureFlagsOptions,
  ExperimentalConfig,
  FlagChangeListener,
  FlagChannel,
  FlagKey,
  FlagSource,
  FlagState,
} from "./flags";
export { choice, flag, list, map, number, optional, record, richText, secret, text, was } from "./ui/fields";
export {
  app,
  Canvas,
  Choice,
  Circles,
  circles,
  defineEvents,
  Divider,
  feature,
  Grid,
  Icon,
  Image,
  Sound,
  Input,
  Lines,
  lines,
  Link,
  Overlay,
  Press,
  Rects,
  rects,
  Scroll,
  Stack,
  Surface,
  Text,
  TextArea,
} from "./ui/feature";
export { iconDrawing, registerIcon } from "./ui/kit/icons";
export { auditEngine, auditFrame, auditMotion, formatAudit } from "./ui/inspect/audit";
export type { TileSize } from "./ui/bento";
export { checkPattern } from "./ui/inspect/conformance";
export type { PatternName } from "./ui/inspect/conformance";
export {
  buildMotionGallery,
  captureMotionTrace,
  composeMotionXRayShapes,
  computeDirectionalMetrics,
  computeSmoothnessLdlj,
  formatMotionReport,
  inspectTransition,
} from "./ui/motion/inspect";
export { formatPerf, PerfTracker } from "./ui/inspect/perf";
export {
  clearSelection,
  closePopup,
  collapseDisclosure,
  computeVariableVirtualWindow,
  computeVirtualWindow,
  createChange,
  defineInteraction,
  definePrimitive,
  disclosureFields,
  expandDisclosure,
  flattenTree,
  isExpanded,
  isSelected,
  moveTreeRow,
  openPopup,
  popupFields,
  rangeFields,
  rangeFromRatio,
  rangeKey,
  ratioFromRange,
  reorderByDrag,
  reorderKey,
  reorderList,
  resizeByDelta,
  resizeFields,
  resizeKey,
  rovingFields,
  rovingFocusItem,
  rovingKey,
  rovingMove,
  selectAll,
  selectionFields,
  selectItem,
  selectRange,
  spatialMove,
  stepRange,
  toggleDisclosure,
  toggleItem,
  togglePopup,
  toggleTreeNode,
  transferItem,
  treeFields,
  treeKey,
  treeRowBlock,
  typeaheadFields,
  typeaheadKey,
  clampRange,
} from "./ui/kit/behaviors";
export type {
  ChangeDetail,
  DisclosureState,
  FlatTreeRow,
  InteractionComponent,
  InteractionContext,
  InteractionDefinition,
  InteractionInfo,
  InteractionSenders,
  PopupState,
  RangeOptions,
  ResizeOptions,
  RovingItem,
  RovingOptions,
  RovingState,
  SelectionOptions,
  SelectionState,
  SpatialDirection,
  SpatialItem,
  TransitionFn,
  TreeNode,
  TreeRow,
  TreeState,
  TypeaheadItem,
  TypeaheadResult,
  TypeaheadState,
  VirtualWindow,
} from "./ui/kit/behaviors";
export { boxPartAt, resizeBox } from "./ui/kit/boxes";
export type { ResizableBox, ResizeLimits } from "./ui/kit/boxes";
export { colorArea, hsvToRgb, parseHex, rgbToHsv, toHex } from "./ui/kit/color";
export type { Hsv } from "./ui/kit/color";
export { matchLetters, matchPieces, matchScore } from "./ui/kit/match";
export type { MatchMode } from "./ui/kit/match";
export { Board, HoldPress, Pad, RepeatPress, SegmentedControl, SuggestList, suggestKey, WheelPicker } from "./ui/kit/pointer-controls";
export { cropShapes, type CropFrame, type CropPicture, type CropShapes } from "./ui/kit/picture-frames";
export { fitView, inView, revealView, toContent, type View, wheelView, type ZoomLimits, zoomView } from "./ui/kit/viewport";
export type { BoardItem, BoardProps, HoldPressProps, PadHover, PadPart, PadPoint, PadProps, PadWheel, RepeatPressProps, SegmentedControlProps, Suggestion, SuggestListProps, WheelPickerProps } from "./ui/kit/pointer-controls";
export { computeAnchoredPosition } from "./ui/kit/positioning";
export { dragSpan, grabSpan, isSpanFree, nextSpan, nudgeSpan, removeActiveSpan, spanFields, spanLanes } from "./ui/kit/spans";
export type { Span, SpanRules, SpanState } from "./ui/kit/spans";
export {
  Accordion,
  AlertDialog,
  Autocomplete,
  Avatar,
  Badge,
  Banner,
  Bento,
  BentoCard,
  Breadcrumb,
  Button,
  Calendar,
  Card,
  Carousel,
  Checkbox,
  CheckboxGroup,
  Collapsible,
  ColorPicker,
  Combobox,
  CommandPalette,
  ConfirmPress,
  ContextMenu,
  DataTable,
  DateInput,
  DatePicker,
  Dialog,
  Drawer,
  EmptyState,
  FieldRow,
  FileInput,
  HoverCard,
  IconButton,
  ImageCropper,
  Kbd,
  ListRow,
  Listbox,
  Menu,
  Menubar,
  Meter,
  Modal,
  NavigationMenu,
  NumberInput,
  OtpInput,
  Pagination,
  PinInput,
  Popover,
  Progress,
  RadioGroup,
  RangeSlider,
  Rating,
  ReorderList,
  Section,
  Select,
  Slider,
  SplitPane,
  Stepper,
  Steps,
  Switch,
  Tabs,
  TagsInput,
  TimeInput,
  Toast,
  Toaster,
  Toggle,
  ToggleGroup,
  Toolbar,
  Tooltip,
  TreeView,
  VirtualList,
} from "./ui/kit";
export type {
  ButtonProps,
  IconButtonProps,
  ListRowProps,
  AccordionItem,
  AccordionProps,
  AlertDialogProps,
  AutocompleteProps,
  AvatarProps,
  BreadcrumbItem,
  BreadcrumbProps,
  CalendarProps,
  CarouselProps,
  CarouselSlide,
  CheckboxGroupOption,
  CheckboxGroupProps,
  CollapsibleProps,
  ColorPickerProps,
  ComboboxProps,
  ConfirmPressProps,
  CommandGroup,
  CommandItem,
  CommandPage,
  CommandPaletteProps,
  ContextMenuProps,
  CropRect,
  DataTableColumn,
  DataTableProps,
  DataTableRow,
  DateInputProps,
  DatePickerProps,
  DateRange,
  DialogProps,
  DrawerProps,
  FieldProps,
  FileEntry,
  FileInputProps,
  HoverCardProps,
  ImageCropperProps,
  ListboxOption,
  ListboxProps,
  MenuItem,
  MenuProps,
  MenubarMenu,
  MenubarProps,
  MeterProps,
  NavigationMenuItem,
  NavigationMenuProps,
  NumberInputProps,
  OtpInputProps,
  PaginationProps,
  PopoverProps,
  RadioGroupOption,
  RadioGroupProps,
  RangeSliderProps,
  RatingProps,
  ReorderItem,
  ReorderListProps,
  SelectOption,
  SelectProps,
  SplitPaneProps,
  StepperItem,
  StepperProps,
  TabItem,
  TabsProps,
  TagsInputProps,
  TimeInputProps,
  ToastEntry,
  ToasterProps,
  ToggleGroupItem,
  ToggleGroupProps,
  ToolbarProps,
  TooltipProps,
  TreeViewProps,
  VirtualListProps,
} from "./ui/kit";
export { createRouter, formatPath, matchPath, screen } from "./ui/router";
export type { ResolvedRoute, RouteMatch, RouterFeature, RouterOptions, Screen, ScreenContext, ScreenDefinition, ScreenGuardContext } from "./ui/router";
export { createAgent, registerWebMcpTools } from "./ui/inspect/agent-bridge";
export type {
  AgentActionInfo,
  AgentControl,
  AgentOptions,
  AgentQuery,
  AgentQueryMatch,
  AgentRouteInfo,
  AgentSnapshot,
  AgentStep,
  AgentStepResult,
  DoomedAgent,
  WebMcpModelContext,
  WebMcpToolAnnotations,
  WebMcpToolRegistration,
} from "./ui/inspect/agent-bridge";
export { clamp, ease, lerp, lerpColor, spring, stepSpring, tween } from "./ui/motion";
export { createVelocityTracker, projectDistance, rubberBand } from "./ui/motion/gesture";
export type { DragAxis, VelocityTracker } from "./ui/motion/gesture";
export { springFields, springPlace, springStep, springTo } from "./ui/motion/spring-point";
export type { SpringPoint } from "./ui/motion/spring-point";
export { evalCubicBezier, fittsDurationMs, minimumJerk, planPointerPath, retargetPointerPath } from "./ui/motion/pointer";
export type { PlannedPointerPath } from "./ui/motion/pointer";
export {
  contrast,
  defineColor,
  defineColors,
  definePalette,
  definePalettes,
  isColorToken,
  isPaletteToken,
  MOTION_PERSONALITIES,
  oklch,
  oklchOver,
  overrideColor,
  unreadable,
} from "./ui/tokens";
export { fromPalette } from "./ui/tokens/palette";
export type { PaletteSeed } from "./ui/tokens/palette";
export { DtcgError, fromDTCG } from "./ui/tokens/dtcg";
export type {
  DtcgErrorCode,
  DtcgInput,
  DtcgMapping,
  DtcgOptions,
  DtcgResolverDocument,
  DtcgResult,
  DtcgSource,
  DtcgTier,
  DtcgType,
} from "./ui/tokens/dtcg";
export { collection, defineSync, deterministicUid } from "./sync/schema";
export {
  compactRichText,
  isRichTextDoc,
  mergeRichText,
  richTextDelete,
  richTextDiff,
  richTextFrom,
  richTextInsert,
  richTextSplice,
} from "./sync/richtext";
export type { RichTextDoc, RichTextId, RichTextOp } from "./sync/richtext";
export { OpfsSqliteSyncStorage, requestPersistentStorage } from "./sync/storage/idb";
export type { WebSqlExecutor } from "./sync/storage/idb";
export type {
  A11yProps,
  Align,
  App,
  CanvasColor,
  Gradient,
  DragEvent,
  Drawing,
  Element,
  EventSchema,
  EventsMap,
  Feature,
  ScopedFeatureProps,
  HeightRole,
  Ink,
  KeyEvent,
  Node,
  Gap,
  Padding,
  TokenPadding,
  SidePadding,
  Placement,
  Point,
  PressEvent,
  RovingOrientation,
  TextWeight,
  UiControls,
  Used,
  WidthRole,
} from "./ui/feature";
export type { AuditFinding, AuditOptions, AuditRule, AuditSeverity, MotionAuditOptions } from "./ui/inspect/audit";
export type {
  CapturedMotionFrame,
  CrossingPoint,
  GalleryVariantReport,
  MotionCaptureOptions,
  MotionCaptureResult,
  MotionReport,
  MoverKind,
  MoverReport,
  SceneMotionSummary,
} from "./ui/motion/inspect";
export type { FrameSample, PerfReport, PerfThresholds, PerfWarning, PerfWarningKind } from "./ui/inspect/perf";
export type { IconPath } from "./ui/kit/icon-path";
export type { IconName, IconPart } from "./ui/kit/icons";
export type { Infer } from "./ui/fields";
/** Accessible form field wrapper (value) & serializable state field schema (type). */
export const Field = FieldComponent;
export type Field<T> = FieldSchema<T>;
export type { Easing, MotionPreset, SpringStep } from "./ui/motion";
export type {
  CodeColor,
  Color,
  ColorName,
  Colors,
  ColorToken,
  ControlMetrics,
  ControlPadding,
  ControlRadius,
  CustomColorLook,
  CustomColorMap,
  CustomColors,
  Design,
  FontFiles,
  Fonts,
  Glass,
  GlassTone,
  MotionName,
  MotionPersonality,
  OwnColor,
  PaletteToken,
  RadiusName,
  ResolvedControls,
  Signal,
  SpaceName,
  SpringToken,
  SurfaceTone,
  TextSize,
} from "./ui/tokens";
export type {
  MacCodeSignatureInfo,
  MacKeychainBackend,
  MacKeychainConfig,
  MacKeychainDiagnostic,
  MacKeychainMode,
  MacKeychainPlan,
} from "./sync/keychain-macos";
export type { ChosenFile, CursorKind, FileChoice, ImageShape, InputEvent, ShadowSize, Shape } from "./window";
export type {
  AuthCredentials,
  CursorAnchor,
  CursorPoint,
  MutationRejection,
  OutboxMutation,
  PatchOp,
  PeerPresence,
  PullResponse,
  PushResponse,
  SyncCookie,
  SyncStatus,
  SyncStatusKind,
} from "./sync/protocol";
export type {
  CollectionSchema,
  CollectionTx,
  CollectionView,
  InverseMutation,
  MutatorContext,
  MutatorDef,
  PresenceActionControls,
  PresenceDefinition,
  PresenceView,
  RowOf,
  SyncActionControls,
  SyncDbView,
  SyncMutateCalls,
  SyncReadTx,
  SyncSchema,
  SyncTx,
} from "./sync/schema";

/** What an entry module without features works with. */
export interface AppContext {
  window: Pick<AppWindow, "draw" | "setTitle" | "copy"> & {
    /** The size when this version starts. After that, `resize` events have it. */
    width: number;
    height: number;
    onEvent(handler: (event: InputEvent) => void): void;
    /** Tells the window whether to notify this process on every display refresh. */
    animate?(active: boolean): void;
    onFrame?(handler: () => void): void;
    /** Enables or disables passive mouse hover tracking (`pointer` / `pointerLeave`) for live cursors. */
    trackPointer?(active: boolean): void;
    /** Updates the native OS pointer cursor shape. */
    setCursor?(cursor: CursorKind): void;
    /** Opens a safe external URL in the OS default browser/handler. */
    openUrl?(url: string): void;
    /** Opens the file dialog. What someone chooses comes as a `files` event. */
    chooseFiles?(choice: FileChoice): void;
    /** Whether files can be dropped where they are now. */
    takeFiles?(active: boolean): void;
    /** Gives the window the app's own fonts, as `data:` URLs. */
    setFonts?(fonts: Fonts): void;
  };
  sync: {
    /** Sends a sync/presence command to the long-lived window-process transport. */
    send(command: SyncCommand): void;
    onEvent(handler: (event: SyncEvent) => void): void;
  };
  /** Carried from each version to the next. It can hold anything that `structuredClone` can copy. */
  state: Record<string, unknown>;
}

/** What the app's entry module exports, if its default export isn't an `app`. */
export interface AppVersion {
  /** Starts this version. The function it returns runs before an update takes over. */
  start(context: AppContext): (() => void) | void;
}

export interface SyncConfig {
  /** Base URL of the sync server endpoints (`/push`, `/pull`, `/live`, `/stream`, `/presence`). Defaults to `${server}/sync`. */
  url?: string;
  auth?: {
    /** Relative or absolute POST path that accepts `{ refreshToken }` and returns `{ token, refreshToken? }`. */
    refreshPath?: string;
  };
}

export interface MacOsConfig {
  /**
   * Explicit macOS Keychain storage policy (guaranteed prompt-free by default):
   * - `"auto"` (default): Uses macOS Data Protection Keychain when signed with a provisioning profile +
   *   `keychain-access-groups` entitlement; otherwise uses restricted `0600` file storage so dev, ad-hoc,
   *   and un-provisioned builds never trigger legacy login Keychain password prompts.
   * - `"data-protection"`: Strictly prefers Data Protection Keychain only, falling back to `0600` file storage.
   * - `"legacy"`: Opt-in non-interactive legacy `login.keychain-db` for Developer ID builds matching `id`
   *   without a provisioning profile (still blocks UI prompts and skips dev/ad-hoc/mismatched binaries).
   * - `"file"`: Always uses restricted `0600` file storage (`auth.json`) and never touches macOS Keychain.
   */
  keychain?: MacKeychainMode | MacKeychainConfig;
  /** Optional path to a macOS `.provisionprofile` (relative to project root or absolute) for Data Protection Keychain. */
  provisioningProfile?: string;
  /** Additional `keychain-access-groups` entitlements to include when signing with a provisioning profile. */
  keychainAccessGroups?: string[];
}

export interface DoomedConfig {
  /** Identifies the app to the operating system, such as "com.example.notes". Never change it after a release. */
  id: string;
  /** The app's name, also used for its files and as the title of its window. */
  name: string;
  /** The version that the operating system shows. Updates have their own. */
  version: string;
  /** The module that updates replace. Its default export is an `app`. */
  entry: string;
  /** Base API/sync server URL, such as "https://api.example.com". */
  server?: string;
  /** Optional sync transport overrides (custom sync path, token refresh endpoint). */
  sync?: SyncConfig;
  /** Explicit macOS signing, provisioning profile, and prompt-free Keychain configuration. */
  macos?: MacOsConfig;
  window: {
    width: number;
    height: number;
    /** 0xRRGGBB. Only for an entry module that draws its own shapes. The background of an `app` is a color of its design. */
    background?: number;
  };
  /** The app's own values for colors, spacing and sizes. */
  design?: Design;
  /**
   * Exposes WebMCP browser agent tools (`doomed_snapshot`, `doomed_query`, `doomed_act`) in web bundles
   * (`doomed web` and `doomed dev --web`). Enabled by default (`true`); set `false` to opt out and omit
   * the browser agent bridge from production web bundles.
   */
  webMcp?: boolean;
  /**
   * Experimental feature flags (`experimental.<key>` or `allFlags: true`).
   * Flags default to ON in `local`/`dev` builds and OFF in releases unless opted in.
   */
  experimental?: ExperimentalConfig;
  /** Leave this out for an app that never updates itself. */
  updates?: {
    /** Where installed apps listen for updates. It becomes part of the app when it is built. */
    server: string;
    /** Optional release channel to subscribe to (e.g. "canary", "lkgr", or "stable"). Defaults to "stable". */
    channel?: string;
    /**
     * Shows each step of an update in the title bar, and slows it down enough to read.
     * Without this, updates apply as soon as they arrive and nothing announces them.
     */
    showSteps?: boolean;
  };
}

/** Lets the editor check and complete `doomed.config.ts`. */
export const defineConfig = (config: DoomedConfig): DoomedConfig => config;
