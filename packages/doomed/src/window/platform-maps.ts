// Cross-platform OS cursor and accessibility role mappings for Linux (X11/AT-SPI) and Windows (Win32/UIA).
// Pure zero-FFI lookup tables so they can be verified cross-platform on any host OS.
import type { A11yRole, CursorKind } from "./index";

/** Standard X11 cursorfont.h glyph indices for `XCreateFontCursor`. */
export const X11_CURSOR_SHAPE: Record<CursorKind, number> = {
  default: 68, // XC_left_ptr
  pointer: 60, // XC_hand2
  text: 152, // XC_xterm
  crosshair: 34, // XC_crosshair
  grab: 52, // XC_fleur
  grabbing: 52, // XC_fleur
  "not-allowed": 0, // XC_X_cursor
  "ew-resize": 108, // XC_sb_h_double_arrow
  "ns-resize": 116, // XC_sb_v_double_arrow
};

/** AT-SPI2 / ATK role names corresponding to every Doomed `A11yRole`. */
export const ATK_ROLE_NAME: Record<A11yRole, string> = {
  heading: "heading",
  text: "static",
  button: "push button",
  link: "link",
  input: "entry",
  choice: "panel",
  option: "list item",
  dialog: "dialog",
  canvas: "canvas",
  image: "image",
  status: "status bar",
  alert: "alert",
  group: "panel",
  tab: "page tab",
  tablist: "page tab list",
  tabpanel: "scroll pane",
  listbox: "list box",
  combobox: "combo box",
  menu: "menu",
  menuitem: "menu item",
  tree: "tree",
  treeitem: "tree item",
  checkbox: "check box",
  switch: "toggle button",
  slider: "slider",
  grid: "table",
  gridcell: "table cell",
  radiogroup: "panel",
  radio: "radio button",
  toolbar: "tool bar",
  menubar: "menu bar",
  meter: "level bar",
  alertdialog: "alert",
  navigation: "landmark",
  progressbar: "progress bar",
  spinbutton: "spin button",
};

/** Standard Win32 `IDC_*` system cursor resource IDs for `LoadCursorW(null, id)`. */
export const WIN32_CURSOR_ID: Record<CursorKind, number> = {
  default: 32512, // IDC_ARROW
  pointer: 32649, // IDC_HAND
  text: 32513, // IDC_IBEAM
  crosshair: 32515, // IDC_CROSS
  grab: 32646, // IDC_SIZEALL
  grabbing: 32646, // IDC_SIZEALL
  "not-allowed": 32648, // IDC_NO
  "ew-resize": 32644, // IDC_SIZEWE
  "ns-resize": 32645, // IDC_SIZENS
};

/** Windows UI Automation `UIA_*ControlTypeId` constants for every Doomed `A11yRole`. */
export const UIA_CONTROL_TYPE: Record<A11yRole, number> = {
  heading: 50020, // UIA_TextControlTypeId (with heading style)
  text: 50020, // UIA_TextControlTypeId
  button: 50000, // UIA_ButtonControlTypeId
  link: 50005, // UIA_HyperlinkControlTypeId
  input: 50004, // UIA_EditControlTypeId
  choice: 50008, // UIA_ListControlTypeId
  option: 50007, // UIA_ListItemControlTypeId
  dialog: 50032, // UIA_WindowControlTypeId
  canvas: 50006, // UIA_ImageControlTypeId
  image: 50006, // UIA_ImageControlTypeId
  status: 50017, // UIA_StatusBarControlTypeId
  alert: 50020, // UIA_TextControlTypeId (live region assertive)
  group: 50026, // UIA_GroupControlTypeId
  tab: 50019, // UIA_TabItemControlTypeId
  tablist: 50018, // UIA_TabControlTypeId
  tabpanel: 50033, // UIA_PaneControlTypeId
  listbox: 50008, // UIA_ListControlTypeId
  combobox: 50003, // UIA_ComboBoxControlTypeId
  menu: 50009, // UIA_MenuControlTypeId
  menuitem: 50011, // UIA_MenuItemControlTypeId
  tree: 50023, // UIA_TreeControlTypeId
  treeitem: 50024, // UIA_TreeItemControlTypeId
  checkbox: 50002, // UIA_CheckBoxControlTypeId
  switch: 50002, // UIA_CheckBoxControlTypeId (TogglePattern)
  slider: 50015, // UIA_SliderControlTypeId
  grid: 50027, // UIA_DataGridControlTypeId
  gridcell: 50029, // UIA_DataItemControlTypeId
  radiogroup: 50026, // UIA_GroupControlTypeId
  radio: 50013, // UIA_RadioButtonControlTypeId
  toolbar: 50021, // UIA_ToolBarControlTypeId
  menubar: 50010, // UIA_MenuBarControlTypeId
  meter: 50012, // UIA_ProgressBarControlTypeId
  alertdialog: 50032, // UIA_WindowControlTypeId
  navigation: 50026, // UIA_GroupControlTypeId
  progressbar: 50012, // UIA_ProgressBarControlTypeId
  spinbutton: 50016, // UIA_SpinnerControlTypeId
};
