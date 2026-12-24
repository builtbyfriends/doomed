// Native macOS VoiceOver accessibility tree built lazily from Doomed's semantic UI nodes.
// Zero Objective-C accessibility objects or FFI bindings are initialized unless VoiceOver queries the view.
import { dlopen, ptr } from "bun:ffi";
import { DROP_METHODS } from "./files";
import { cstring, defineClass, getClass, loadFramework, message, nsString, selector, withAutoreleasePool, type ObjectPointer } from "../objc";
import type { A11yNode, A11yRole } from "..";

const CGRECT_ENCODING = cstring("{CGRect={CGPoint=dd}{CGSize=dd}}");

const AX_ROLE: Record<A11yRole, string> = {
  heading: "AXStaticText",
  text: "AXStaticText",
  status: "AXStaticText",
  alert: "AXStaticText",
  button: "AXButton",
  link: "AXLink",
  input: "AXTextField",
  choice: "AXRadioGroup",
  option: "AXRadioButton",
  canvas: "AXImage",
  image: "AXImage",
  dialog: "AXSheet",
  group: "AXGroup",
  tab: "AXRadioButton",
  tablist: "AXTabGroup",
  tabpanel: "AXGroup",
  listbox: "AXList",
  combobox: "AXComboBox",
  menu: "AXMenu",
  menuitem: "AXMenuItem",
  tree: "AXOutline",
  treeitem: "AXRow",
  checkbox: "AXCheckBox",
  switch: "AXCheckBox",
  slider: "AXSlider",
  grid: "AXGrid",
  gridcell: "AXCell",
  radiogroup: "AXRadioGroup",
  radio: "AXRadioButton",
  toolbar: "AXToolbar",
  menubar: "AXMenuBar",
  meter: "AXLevelIndicator",
  alertdialog: "AXSheet",
  navigation: "AXGroup",
  progressbar: "AXProgressIndicator",
  spinbutton: "AXIncrementor",
};

const AX_ROLE_DESCRIPTION: Partial<Record<A11yRole, string>> = {
  heading: "heading",
  status: "status",
  alert: "alert",
  canvas: "drawing",
};

interface A11yBindings {
  postNotification: (element: ObjectPointer, notification: ObjectPointer) => void;
  get: ReturnType<typeof message<{ args: ["ptr", "ptr"]; returns: "ptr" }>>;
  getObj2: ReturnType<typeof message<{ args: ["ptr", "ptr", "ptr", "ptr"]; returns: "ptr" }>>;
  setObj: ReturnType<typeof message<{ args: ["ptr", "ptr", "ptr"]; returns: "void" }>>;
  setObj2: ReturnType<typeof message<{ args: ["ptr", "ptr", "ptr", "ptr"]; returns: "void" }>>;
  setBool: ReturnType<typeof message<{ args: ["ptr", "ptr", "bool"]; returns: "void" }>>;
  run: ReturnType<typeof message<{ args: ["ptr", "ptr"]; returns: "void" }>>;
  numberWithInt: ReturnType<typeof message<{ args: ["ptr", "ptr", "i32"]; returns: "ptr" }>>;
}

let cachedBindings: A11yBindings | undefined;

function bindings(): A11yBindings {
  if (!cachedBindings) {
    const { symbols: appkit } = dlopen("/System/Library/Frameworks/AppKit.framework/AppKit", {
      NSAccessibilityPostNotification: { args: ["ptr", "ptr"], returns: "void" },
    });
    cachedBindings = {
      postNotification: appkit.NSAccessibilityPostNotification as unknown as (element: ObjectPointer, notification: ObjectPointer) => void,
      get: message({ args: ["ptr", "ptr"], returns: "ptr" }),
      getObj2: message({ args: ["ptr", "ptr", "ptr", "ptr"], returns: "ptr" }),
      setObj: message({ args: ["ptr", "ptr", "ptr"], returns: "void" }),
      setObj2: message({ args: ["ptr", "ptr", "ptr", "ptr"], returns: "void" }),
      setBool: message({ args: ["ptr", "ptr", "bool"], returns: "void" }),
      run: message({ args: ["ptr", "ptr"], returns: "void" }),
      numberWithInt: message({ args: ["ptr", "ptr", "i32"], returns: "ptr" }),
    };
  }
  return cachedBindings;
}

const ptrKey = (object: ObjectPointer): bigint => (typeof object === "bigint" ? object : BigInt(object));

const pressHandlers = new Map<bigint, () => void>();
const viewProviders = new Map<bigint, () => ObjectPointer>();

let elementClass: ObjectPointer | undefined;
let viewClass: ObjectPointer | undefined;

function a11yElementClass(): ObjectPointer {
  if (!elementClass) {
    elementClass = defineClass("DoomedA11yElement", "NSAccessibilityElement", {
      accessibilityPerformPress: {
        returns: "bool",
        call: (self) => {
          if (!self) return false;
          const handler = pressHandlers.get(ptrKey(self));
          if (!handler) return false;
          handler();
          return true;
        },
      },
    });
  }
  return elementClass;
}

/** An NSView subclass that exposes Doomed's semantic UI tree to VoiceOver on demand. */
export function doomedViewClass(): ObjectPointer {
  if (!viewClass) {
    loadFramework("AppKit", "NSApplicationLoad");
    viewClass = defineClass("DoomedView", "NSView", {
      isAccessibilityElement: { returns: "bool", call: () => false },
      accessibilityRole: { returns: "ptr", call: () => nsString("AXGroup") },
      accessibilityChildren: {
        returns: "ptr",
        call: (self) => {
          const { get } = bindings();
          if (!self) return get(getClass("NSArray"), selector("array"))!;
          const provider = viewProviders.get(ptrKey(self));
          return provider ? provider() : get(getClass("NSArray"), selector("array"))!;
        },
      },
      ...DROP_METHODS,
    });
  }
  return viewClass;
}

/** Registers the callback that supplies an NSArray of NSAccessibilityElement children for a DoomedView. */
export function attachAccessibility(view: ObjectPointer, provideChildren: () => ObjectPointer): () => void {
  const key = ptrKey(view);
  viewProviders.set(key, provideChildren);
  return () => viewProviders.delete(key);
}

/** Sets a CGRect property via KVC NSValue so it is ABI-safe on both Apple Silicon and Intel Macs. */
function setFrameInParentSpace(element: ObjectPointer, x: number, y: number, width: number, height: number): void {
  const { getObj2, setObj2 } = bindings();
  const rect = new Float64Array([x, y, width, height]);
  const value = getObj2(getClass("NSValue"), selector("valueWithBytes:objCType:"), ptr(rect), CGRECT_ENCODING);
  setObj2(element, selector("setValue:forKey:"), value, nsString("accessibilityFrameInParentSpace"));
}

/** Creates one retained DoomedA11yElement configured from an A11yNode. */
export function createA11yElement(parent: ObjectPointer | null, node: A11yNode, viewHeight: number, onPress?: () => void): ObjectPointer {
  const { get, setObj, setBool, numberWithInt } = bindings();
  const element = get(get(a11yElementClass(), selector("alloc")), selector("init"))!;
  if (parent) setObj(element, selector("setAccessibilityParent:"), parent);
  setObj(element, selector("setAccessibilityRole:"), nsString(AX_ROLE[node.role]));
  const desc = AX_ROLE_DESCRIPTION[node.role];
  if (desc) setObj(element, selector("setAccessibilityRoleDescription:"), nsString(desc));
  setObj(element, selector("setAccessibilityLabel:"), nsString(node.label));
  if (node.group) setObj(element, selector("setAccessibilityHelp:"), nsString(node.group));
  if (node.value !== undefined) setObj(element, selector("setAccessibilityValue:"), nsString(node.value));
  else if (node.valueNow !== undefined) {
    const num = numberWithInt(getClass("NSNumber"), selector("numberWithInt:"), Math.round(node.valueNow));
    setObj(element, selector("setAccessibilityValue:"), num);
  } else if (node.checked !== undefined) {
    const num = numberWithInt(getClass("NSNumber"), selector("numberWithInt:"), node.checked === true ? 1 : node.checked === "mixed" ? 2 : 0);
    setObj(element, selector("setAccessibilityValue:"), num);
  } else if (node.role === "option") {
    const num = numberWithInt(getClass("NSNumber"), selector("numberWithInt:"), node.selected ? 1 : 0);
    setObj(element, selector("setAccessibilityValue:"), num);
  }
  if (node.expanded !== undefined) setBool(element, selector("setAccessibilityDisclosed:"), node.expanded);
  setBool(element, selector("setAccessibilityEnabled:"), !node.disabled);
  if (node.selected !== undefined) setBool(element, selector("setAccessibilitySelected:"), node.selected);
  if (node.focused !== undefined) setBool(element, selector("setAccessibilityFocused:"), node.focused);
  // AppKit view coordinates have their origin at the bottom-left; Doomed coordinates have origin at the top-left.
  const appKitY = viewHeight - node.y - node.height;
  setFrameInParentSpace(element, node.x, appKitY, node.width, node.height);
  if (
    onPress &&
    !node.disabled &&
    (node.role === "button" ||
      node.role === "link" ||
      node.role === "option" ||
      node.role === "input" ||
      node.role === "tab" ||
      node.role === "menuitem" ||
      node.role === "treeitem" ||
      node.role === "checkbox" ||
      node.role === "switch")
  ) {
    pressHandlers.set(ptrKey(element), onPress);
  }
  return element;
}

/** Manages the cached NSArray of native NSAccessibilityElements for one window. */
export class AccessibilityTree {
  private elements: ObjectPointer[] = [];
  private array: ObjectPointer | undefined;
  private stale = true;
  private lastHeight = -1;
  /** Becomes true only once macOS VoiceOver or an assistive tool actually inspects the view. */
  private active = false;

  constructor(private readonly view: ObjectPointer) {}

  /** Marks the cached accessibility tree dirty and notifies VoiceOver if active. */
  dirty(): void {
    this.stale = true;
    if (this.active) {
      const { postNotification } = bindings();
      withAutoreleasePool(() => postNotification(this.view, nsString("AXLayoutChanged")));
    }
  }

  /** Returns an autoreleased NSArray of NSAccessibilityElement children for AppKit's `accessibilityChildren`. */
  children(nodes: A11yNode[], viewHeight: number, onPress: (node: A11yNode) => void): ObjectPointer {
    const { get, setObj } = bindings();
    this.active = true;
    if (!this.stale && this.array && this.lastHeight === viewHeight) {
      return get(get(this.array, selector("retain"))!, selector("autorelease"))!;
    }
    this.release();
    const mutable = get(get(getClass("NSMutableArray"), selector("alloc")), selector("init"))!;
    for (const node of nodes) {
      const el = createA11yElement(this.view, node, viewHeight, () => onPress(node));
      setObj(mutable, selector("addObject:"), el);
      this.elements.push(el);
    }
    this.array = mutable;
    this.lastHeight = viewHeight;
    this.stale = false;
    return get(get(mutable, selector("retain"))!, selector("autorelease"))!;
  }

  private release(): void {
    if (this.elements.length === 0 && !this.array) return;
    const { run } = bindings();
    for (const el of this.elements) {
      pressHandlers.delete(ptrKey(el));
      run(el, selector("release"));
    }
    this.elements = [];
    if (this.array) {
      run(this.array, selector("release"));
      this.array = undefined;
    }
  }

  destroy(): void {
    this.release();
  }
}
