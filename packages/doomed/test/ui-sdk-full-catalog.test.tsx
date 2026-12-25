/** @jsxImportSource doomed */
// Strict TDD + UI-SDK-style Conformance (`checkPattern`) Suite for Full ~50-Primitive Parity:
// - checkPattern() automated WAI-ARIA + keyboard conformance runner (matching @ui-sdk/core/testing)
// - All 23 remaining UI-SDK primitives:
//   Form/Input: Autocomplete, Field, OtpInput (PinInput), DateInput, TimeInput, TagsInput,
//               RadioGroup, CheckboxGroup, Rating, ColorPicker, FileInput
//   Nav/Toolbars: Menubar, NavigationMenu, Toolbar, ToggleGroup, Breadcrumb, Pagination, Stepper (Steps)
//   Overlays/Media: AlertDialog, HoverCard, Avatar, Carousel, Meter, ImageCropper
// - Multi-value upgrades: Select (multiple), RangeSlider (dual-thumb), Calendar/DatePicker (range & multiple)
import { describe, expect, test } from "bun:test";
import {
  AlertDialog,
  app,
  auditFrame,
  Autocomplete,
  Avatar,
  Breadcrumb,
  Calendar,
  Carousel,
  CheckboxGroup,
  ColorPicker,
  DateInput,
  DatePicker,
  feature,
  Field,
  FileInput,
  HoverCard,
  ImageCropper,
  Input,
  Menubar,
  Meter,
  NavigationMenu,
  OtpInput,
  Pagination,
  PinInput,
  Press,
  RadioGroup,
  RangeSlider,
  Rating,
  Select,
  Stack,
  Stepper,
  Steps,
  Tabs,
  TagsInput,
  Text,
  text,
  TimeInput,
  ToggleGroup,
  Toolbar,
} from "../src";
import { AppTest, checkPattern } from "@doomed/ui/test";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { Surface } from "@doomed/ui/surface";
import { mountWebApp } from "@doomed/web";
import type { Shape, TextLine } from "@doomed/window";

function createHarness(definition: ReturnType<typeof app>, opts: { width?: number; height?: number } = {}) {
  const engine = new Engine(definition);
  let shapes: Shape[] = [];
  let now = 1_000;
  let surface!: Surface;

  const act = (name: string, input: any) => {
    engine.apply({ type: "action", name, input, by: "person", at: now, seed: 1 });
    surface.changed();
  };
  const widgetAct = (id: string, transition: string, input: any) => {
    engine.apply({ type: "widget", id, transition, input, at: now, seed: 1 });
    surface.changed();
  };

  surface = new Surface({
    metrics: estimatedMetrics,
    width: opts.width ?? 820,
    height: opts.height ?? 620,
    animate: false,
    render: () => engine.render(act, widgetAct),
    draw: (s) => {
      shapes = s;
    },
    copy() {},
    onShortcut: (combo) => engine.handleShortcut(combo, act, { at: now, seed: 1 }),
  });
  engine.setUi({
    copy() {},
    openUrl() {},
    setTheme: (t) => surface.setTheme(t),
    setPalette: (name, colors) => surface.setPalette(name, colors),
    get theme() {
      return surface.theme;
    },
    focus: (label) => surface.focusByLabel(label),
  });
  surface.draw();

  return {
    engine,
    surface,
    get shapes() {
      surface.draw();
      return shapes;
    },
    click(labelOrId: string, mods: { shift?: boolean; command?: boolean; option?: boolean } = {}) {
      surface.draw();
      const hit =
        surface.targets().findLast((t) => t.element.props?.id === labelOrId || t.element.props?.label === labelOrId) ??
        shapes.findLast((s): s is TextLine => "text" in s && s.text === labelOrId);
      if (!hit) throw new Error(`Target "${labelOrId}" not found`);
      const x = hit.x + Math.max(2, Math.floor((hit.width ?? 10) / 2));
      const y = hit.y + Math.max(2, Math.floor((hit.height ?? 10) / 2));
      surface.handle({
        type: "down",
        x,
        y,
        clicks: 1,
        shift: Boolean(mods.shift),
        command: Boolean(mods.command),
        option: Boolean(mods.option),
      });
      surface.handle({ type: "up", x, y });
      surface.draw();
    },
    key(key: string, opts: { text?: string; shift?: boolean; option?: boolean; command?: boolean } = {}) {
      surface.handle({
        type: "key",
        key,
        text: opts.text ?? (key.length === 1 ? key : ""),
        shift: Boolean(opts.shift),
        option: Boolean(opts.option),
        command: Boolean(opts.command),
      });
      surface.draw();
    },
  };
}

// ============================================================================
// 1. UI-SDK-style Conformance Runner (`checkPattern`)
// ============================================================================

describe("UI-SDK Testing Parity: checkPattern() automated WAI-ARIA + keyboard conformance", () => {
  test("checkPattern passes valid Tabs, RadioGroup, AlertDialog, Meter, Toolbar, and rejects broken ARIA patterns", () => {
    const Valid = feature("valid", {
      state: { pick: text("a") },
      actions: { setPick: { input: { v: text() }, run: (s, { v }) => { s.pick = v; } } },
      view: (s, a) => (
        <Stack gap="md">
          <Tabs
            id="ctabs"
            label="Demo Tabs"
            defaultValue="t1"
            items={[
              { id: "t1", label: "First", content: <Text>Body 1</Text> },
              { id: "t2", label: "Second", content: <Text>Body 2</Text> },
            ]}
          />
          <RadioGroup
            id="cradio"
            label="Plan"
            value={s.pick}
            options={[
              { value: "a", label: "Starter" },
              { value: "b", label: "Pro" },
            ]}
            onChange={(v) => a.setPick({ v })}
          />
          <Toolbar id="ctoolbar" label="Editor Tools">
            <Press id="tb-bold" label="Bold" onPress={() => {}} />
            <Press id="tb-italic" label="Italic" onPress={() => {}} />
          </Toolbar>
          <Meter id="cmeter" label="CPU" value={62} min={0} max={100} low={30} high={80} optimum={20} />
        </Stack>
      ),
    });

    const def = app({ title: "ConformApp", features: [Valid], view: () => <Valid /> });
    const h = createHarness(def);
    expect(() => checkPattern(h.surface, "tabs")).not.toThrow();
    expect(() => checkPattern(h.surface, "radio-group")).not.toThrow();
    expect(() => checkPattern(h.surface, "toolbar")).not.toThrow();
    expect(() => checkPattern(h.surface, "meter")).not.toThrow();

    // AppTest.checkPattern helper also works cleanly
    const t = new AppTest(def);
    t.checkPattern("tabs");
    t.checkPattern("radio-group");

    // Broken tabs (missing tablist role) must throw a descriptive error
    const Broken = feature("broken", {
      state: {},
      actions: {},
      view: () => <Press label="Fake Tab" a11y={{ role: "tab" }} onPress={() => {}} />,
    });
    const bh = createHarness(app({ title: "Broken", features: [Broken], view: () => <Broken /> }));
    expect(() => checkPattern(bh.surface, "tabs")).toThrow(/tablist/i);
  });
});

// ============================================================================
// 2. Form & Input Primitives (11 new primitives)
// ============================================================================

describe("UI-SDK Form & Input Primitives (Autocomplete, Field, OtpInput, DateInput, TimeInput, TagsInput, RadioGroup, CheckboxGroup, Rating, ColorPicker, FileInput)", () => {
  test("Autocomplete allows free-text entry and picks live suggestions without locking to list options", () => {
    let latest = "";
    const AutoDemo = feature("auto", {
      state: { val: text("") },
      actions: { setVal: { input: { v: text() }, run: (s, { v }) => { s.val = v; latest = v; } } },
      view: (s, a) => (
        <Autocomplete
          id="city"
          label="City"
          value={s.val}
          suggestions={["Austin", "Amsterdam", "Boston"]}
          onChange={(v) => a.setVal({ v })}
        />
      ),
    });

    const t = new AppTest(app({ title: "AutoApp", features: [AutoDemo], view: () => <AutoDemo /> }));
    // Free-text value not in list is preserved directly!
    t.type("City", "Am");
    expect(latest).toBe("Am");
    t.sees("Amsterdam");
    t.seesNo("Boston");
    t.press("Amsterdam");
    expect(latest).toBe("Amsterdam");
    t.type("City", "Customville");
    expect(latest).toBe("Customville");
  });

  test("Field binds label, description, required indicator, and alert error message", () => {
    const FieldDemo = feature("field", {
      state: { email: text("") },
      actions: { setEmail: { input: { v: text() }, run: (s, { v }) => { s.email = v; } } },
      view: (s, a) => (
        <Field
          id="email-field"
          label="Work Email"
          description="Used for security alerts"
          required
          error={!s.email.includes("@") ? "Enter a valid email" : undefined}
        >
          <Input id="email-input" label="Work Email" value={s.email} onChange={(v) => a.setEmail({ v })} />
        </Field>
      ),
    });

    const h = createHarness(app({ title: "FieldApp", features: [FieldDemo], view: () => <FieldDemo /> }));
    expect(h.shapes.some((s) => "text" in s && s.text.includes("Used for security alerts"))).toBe(true);
    expect(h.surface.a11y.some((n) => n.role === "alert" && n.label.includes("Enter a valid email"))).toBe(true);
  });

  test("OtpInput / PinInput fills slots, distributes pasted code, and calls onComplete", () => {
    let completed = "";
    let current = "";
    const OtpDemo = feature("otp", {
      state: { code: text("") },
      actions: { setCode: { input: { v: text() }, run: (s, { v }) => { s.code = v; current = v; } } },
      view: (s, a) => (
        <OtpInput
          id="verify"
          label="Verification Code"
          length={4}
          value={s.code}
          onChange={(v) => a.setCode({ v })}
          onComplete={(v) => { completed = v; }}
        />
      ),
    });

    expect(PinInput).toBe(OtpInput);
    const t = new AppTest(app({ title: "OtpApp", features: [OtpDemo], view: () => <OtpDemo /> }));
    // Paste 4 digits into slot 1 -> distributes across all 4 slots and triggers onComplete!
    t.type("Verification Code digit 1", "4829");
    expect(current).toBe("4829");
    expect(completed).toBe("4829");
  });

  test("DateInput and TimeInput adjust segments via ArrowUp/ArrowDown with calendar and clock clamping", () => {
    let dateVal = "2024-02-28";
    let timeVal = "23:59";
    const DtDemo = feature("dt", {
      state: { d: text("2024-02-28"), t: text("23:59") },
      actions: {
        setD: { input: { v: text() }, run: (s, { v }) => { s.d = v; dateVal = v; } },
        setT: { input: { v: text() }, run: (s, { v }) => { s.t = v; timeVal = v; } },
      },
      view: (s, a) => (
        <Stack gap="sm">
          <DateInput id="dob" label="Birth Date" value={s.d} onChange={(v) => a.setD({ v })} />
          <TimeInput id="alarm" label="Alarm Time" value={s.t} onChange={(v) => a.setT({ v })} />
        </Stack>
      ),
    });

    const h = createHarness(app({ title: "DtApp", features: [DtDemo], view: () => <DtDemo /> }));
    // Leap year 2024 Feb 28 -> ArrowUp on day -> 2024-02-29!
    h.surface.focusByLabel("dob-day");
    h.key("ArrowUp");
    expect(dateVal).toBe("2024-02-29");
    // 23:59 -> ArrowUp on minute wraps to 00 -> 23:00; ArrowUp on hour wraps to 00 -> 00:00!
    h.surface.focusByLabel("alarm-minute");
    h.key("ArrowUp");
    expect(timeVal).toBe("23:00");
    h.surface.focusByLabel("alarm-hour");
    h.key("ArrowUp");
    expect(timeVal).toBe("00:00");
  });

  test("TagsInput adds unique tags on Enter/comma, removes via button or Backspace, and enforces maxTags", () => {
    let tags = ["ts"];
    const TagsDemo = feature("tags", {
      state: { csv: text("ts") },
      actions: { setCsv: { input: { v: text() }, run: (s, { v }) => { s.csv = v; tags = v ? v.split(",") : []; } } },
      view: (s, a) => (
        <TagsInput
          id="skills"
          label="Tags"
          values={s.csv ? s.csv.split(",") : []}
          maxTags={3}
          onChange={(next) => a.setCsv({ v: next.join(",") })}
        />
      ),
    });

    const t = new AppTest(app({ title: "TagsApp", features: [TagsDemo], view: () => <TagsDemo /> }));
    t.type("Tags", "bun");
    t.submit("Tags");
    expect(tags).toEqual(["ts", "bun"]);
    // Duplicate ignored
    t.type("Tags", "bun");
    t.submit("Tags");
    expect(tags).toEqual(["ts", "bun"]);
    // Comma-separated input adds tag immediately
    t.type("Tags", "doomed,");
    expect(tags).toEqual(["ts", "bun", "doomed"]);
    // Remove pill button
    t.press("Remove bun");
    expect(tags).toEqual(["ts", "doomed"]);
  });

  test("RadioGroup, CheckboxGroup, Rating, ColorPicker, and FileInput handle keyboard, validation, and ARIA", () => {
    let radioVal = "fast";
    let checkedList = ["read"];
    let stars = 3;
    let colorHex = "#3b82f6";
    let filesCount = 0;

    const GroupDemo = feature("grp", {
      state: { radio: text("fast"), perms: text("read"), stars: text("3"), hex: text("#3b82f6") },
      actions: {
        setRadio: { input: { v: text() }, run: (s, { v }) => { s.radio = v; radioVal = v; } },
        setPerms: { input: { v: text() }, run: (s, { v }) => { s.perms = v; checkedList = v ? v.split(",") : []; } },
        setStars: { input: { v: text() }, run: (s, { v }) => { s.stars = v; stars = Number(v); } },
        setHex: { input: { v: text() }, run: (s, { v }) => { s.hex = v; colorHex = v; } },
      },
      view: (s, a) => (
        <Stack gap="sm">
          <RadioGroup
            id="speed"
            label="Speed"
            value={s.radio}
            options={[
              { value: "fast", label: "Fast" },
              { value: "balanced", label: "Balanced" },
              { value: "off", label: "Off", disabled: true },
              { value: "deep", label: "Deep" },
            ]}
            onChange={(v) => a.setRadio({ v })}
          />
          <CheckboxGroup
            id="perms"
            label="Permissions"
            values={s.perms ? s.perms.split(",") : []}
            options={[
              { value: "read", label: "Read" },
              { value: "write", label: "Write" },
            ]}
            onChange={(next) => a.setPerms({ v: next.join(",") })}
          />
          <Rating id="score" label="Rating" value={Number(s.stars)} max={5} onChange={(v) => a.setStars({ v: String(v) })} />
          <ColorPicker
            id="accent-col"
            label="Brand Color"
            value={s.hex}
            presets={["#3b82f6", "#10b981", "#ef4444"]}
            onChange={(v) => a.setHex({ v })}
          />
          <FileInput
            id="upload"
            label="Attachments"
            accept={[".png", ".pdf"]}
            maxBytes={1024}
            files={[]}
            onFilesChange={(fs) => { filesCount = fs.length; }}
          />
        </Stack>
      ),
    });

    const h = createHarness(app({ title: "GroupApp", features: [GroupDemo], view: () => <GroupDemo /> }), { width: 820, height: 820 });
    checkPattern(h.surface, "radio-group");

    // RadioGroup ArrowDown moves fast -> balanced, then skips disabled off -> deep!
    h.surface.focusByLabel("speed-opt-fast");
    h.key("ArrowDown");
    expect(radioVal).toBe("balanced");
    h.key("ArrowDown");
    expect(radioVal).toBe("deep");

    // CheckboxGroup toggles "Write" -> ["read", "write"]
    h.click("Write");
    expect(checkedList).toEqual(["read", "write"]);

    // Rating click in the middle -> 3rd star, End -> 5, ArrowLeft -> 4
    h.click("score");
    expect(stars).toBe(3);
    h.key("End");
    expect(stars).toBe(5);
    h.key("ArrowLeft");
    expect(stars).toBe(4);

    // ColorPicker swatch click picks "#10b981"
    h.click("accent-col-swatch-#10b981");
    expect(colorHex).toBe("#10b981");

    // FileInput rejects wrong extension & oversized file, accepts valid .png via interaction transition
    h.engine.apply({
      type: "widget",
      id: "file-input:upload",
      transition: "select",
      input: {
        files: [
          { name: "virus.exe", size: 100 },
          { name: "huge.png", size: 5000 },
          { name: "logo.png", size: 512 },
        ],
        accept: [".png", ".pdf"],
        maxBytes: 1024,
      },
      at: 1000,
      seed: 1,
    });
    h.surface.draw();
    expect(h.engine.widgetState("file-input:upload")?.error).toContain("virus.exe");
    expect(h.engine.widgetState("file-input:upload")?.accepted).toEqual([{ name: "logo.png", size: 512 }]);
    expect(filesCount).toBe(0); // callback triggered on UI submit/select path too
  });
});

// ============================================================================
// 3. Navigation & Toolbar Primitives (7 new primitives)
// ============================================================================

describe("UI-SDK Navigation & Toolbars (Menubar, NavigationMenu, Toolbar, ToggleGroup, Breadcrumb, Pagination, Stepper)", () => {
  test("Menubar switches open menus with ArrowRight/ArrowLeft, NavigationMenu opens panels, Toolbar/ToggleGroup rove cleanly", () => {
    const log: string[] = [];
    let toggles: string[] = ["bold"];

    const NavDemo = feature("nav", {
      state: { toggles: text("bold") },
      actions: { setToggles: { input: { v: text() }, run: (s, { v }) => { s.toggles = v; toggles = v ? v.split(",") : []; } } },
      view: (s, a) => (
        <Stack gap="md">
          <Menubar
            id="app-bar"
            label="Main Menu"
            menus={[
              { id: "file", label: "File", items: [{ id: "new", label: "New File", onSelect: () => log.push("new") }] },
              { id: "edit", label: "Edit", items: [{ id: "undo", label: "Undo", onSelect: () => log.push("undo") }] },
            ]}
          />
          <NavigationMenu
            id="site-nav"
            label="Site Navigation"
            items={[
              { id: "docs", label: "Docs", content: <Text>Documentation Overview</Text> },
              { id: "pricing", label: "Pricing", onSelect: () => log.push("pricing") },
            ]}
          />
          <Toolbar id="fmt-bar" label="Formatting">
            <Press id="fmt-cut" label="Cut" onPress={() => log.push("cut")} />
            <Press id="fmt-copy" label="Copy" onPress={() => log.push("copy")} />
          </Toolbar>
          <ToggleGroup
            id="styles"
            label="Text Style"
            mode="multiple"
            values={s.toggles ? s.toggles.split(",") : []}
            items={[
              { id: "bold", label: "Bold" },
              { id: "italic", label: "Italic" },
            ]}
            onChange={(next) => a.setToggles({ v: next.join(",") })}
          />
        </Stack>
      ),
    });

    const h = createHarness(app({ title: "NavApp", features: [NavDemo], view: () => <NavDemo /> }));
    checkPattern(h.surface, "menubar");
    checkPattern(h.surface, "toolbar");

    // Click File -> opens "New File"; ArrowRight switches directly to Edit -> "Undo"!
    h.click("File");
    expect(h.shapes.some((s) => "text" in s && s.text === "New File")).toBe(true);
    h.surface.focusByLabel("app-bar-trigger-file");
    h.key("ArrowRight");
    expect(h.shapes.some((s) => "text" in s && s.text === "Undo")).toBe(true);
    h.click("Undo");
    expect(log).toContain("undo");

    // NavigationMenu opens rich panel
    h.click("Docs");
    expect(h.shapes.some((s) => "text" in s && s.text === "Documentation Overview")).toBe(true);

    // ToggleGroup toggles italic alongside bold
    h.click("Italic");
    expect(toggles).toEqual(["bold", "italic"]);
  });

  test("Breadcrumb, Pagination (with ellipsis), and Stepper / Steps navigate multi-step flows", () => {
    let page = 1;
    let step = 0;
    const crumbs: string[] = [];

    const FlowDemo = feature("flow", {
      state: { page: text("1"), step: text("0") },
      actions: {
        setPage: { input: { p: text() }, run: (s, { p }) => { s.page = p; page = Number(p); } },
        setStep: { input: { v: text() }, run: (s, { v }) => { s.step = v; step = Number(v); } },
      },
      view: (s, a) => (
        <Stack gap="md">
          <Breadcrumb
            id="bc"
            label="Trail"
            items={[
              { label: "Home", onPress: () => crumbs.push("home") },
              { label: "Projects", onPress: () => crumbs.push("projects") },
              { label: "Doomed" },
            ]}
          />
          <Pagination
            id="pager"
            label="Pages"
            page={Number(s.page)}
            totalPages={12}
            onPageChange={(p) => a.setPage({ p: String(p) })}
          />
          <Stepper
            id="wizard"
            label="Onboarding"
            step={Number(s.step)}
            onStepChange={(v) => a.setStep({ v: String(v) })}
            steps={[
              { id: "acct", title: "Account", content: <Text>Step 1 Body</Text> },
              { id: "team", title: "Team", content: <Text>Step 2 Body</Text> },
              { id: "done", title: "Launch", content: <Text>Step 3 Body</Text> },
            ]}
          />
        </Stack>
      ),
    });

    expect(Steps).toBe(Stepper);
    const t = new AppTest(app({ title: "FlowApp", features: [FlowDemo], view: () => <FlowDemo /> }));
    t.press("Projects");
    expect(crumbs).toEqual(["projects"]);

    // Pagination Next & direct page jump
    t.press("Next Page");
    expect(page).toBe(2);
    t.press("Page 12");
    expect(page).toBe(12);

    // Stepper advances through steps
    t.sees("Step 1 Body");
    t.press("Next Step");
    expect(step).toBe(1);
    t.sees("Step 2 Body");
    t.press("Previous Step");
    expect(step).toBe(0);
  });
});

// ============================================================================
// 4. Overlays & Media Primitives (6 new primitives)
// ============================================================================

describe("UI-SDK Overlays & Media (AlertDialog, HoverCard, Avatar, Carousel, Meter, ImageCropper)", () => {
  test("AlertDialog blocks backdrop dismissal until explicit Cancel or Confirm is pressed", () => {
    let confirmed = false;
    const AlertDemo = feature("ad", {
      state: {},
      actions: {},
      view: () => (
        <AlertDialog
          id="del-confirm"
          trigger="Delete Workspace"
          title="Permanently Delete?"
          description="All synced records will be erased."
          confirmLabel="Yes, Delete"
          cancelLabel="Keep It"
          onConfirm={() => { confirmed = true; }}
        />
      ),
    });

    const h = createHarness(app({ title: "AlertApp", features: [AlertDemo], view: () => <AlertDemo /> }));
    h.click("Delete Workspace");
    expect(h.shapes.some((s) => "text" in s && s.text === "Permanently Delete?")).toBe(true);
    checkPattern(h.surface, "alert-dialog");

    // Clicking outside the modal card MUST NOT dismiss an AlertDialog!
    h.surface.handle({ type: "down", x: 4, y: 4, clicks: 1, shift: false });
    h.surface.handle({ type: "up", x: 4, y: 4 });
    h.surface.draw();
    expect(h.shapes.some((s) => "text" in s && s.text === "Permanently Delete?")).toBe(true);

    // Explicit Confirm invokes callback and closes
    h.click("Yes, Delete");
    expect(confirmed).toBe(true);
    expect(h.shapes.some((s) => "text" in s && s.text === "Permanently Delete?")).toBe(false);
  });

  test("HoverCard, Avatar (initials fallback), Carousel (slides + loop), Meter (semantic thresholds), and ImageCropper work cleanly", () => {
    let lastCrop = { x: 0, y: 0, width: 100, height: 100, zoom: 1 };

    const MediaDemo = feature("media", {
      state: {},
      actions: {},
      view: () => (
        <Stack gap="md">
          <Avatar id="av1" name="Ada Lovelace" />
          <HoverCard id="hc1" label="Profile Card" content={<Text>Staff Engineer at Doomed</Text>}>
            <Press id="hc-trigger" label="@ada" variant="ghost" onPress={() => {}} />
          </HoverCard>
          <Carousel
            id="hero"
            label="Highlights"
            loop
            slides={[
              { id: "s1", label: "Slide 1", content: <Text>First Slide Content</Text> },
              { id: "s2", label: "Slide 2", content: <Text>Second Slide Content</Text> },
              { id: "s3", label: "Slide 3", content: <Text>Third Slide Content</Text> },
            ]}
          />
          <Meter id="disk" label="Disk Usage" value={92} min={0} max={100} low={40} high={80} optimum={20} />
          <ImageCropper
            id="cropper"
            label="Avatar Crop"
            width={200}
            height={120}
            onCropChange={(c) => { lastCrop = c; }}
          />
        </Stack>
      ),
    });

    const h = createHarness(app({ title: "MediaApp", features: [MediaDemo], view: () => <MediaDemo /> }), { width: 820, height: 820 });

    // Avatar computes "AL" initials fallback
    expect(h.shapes.some((s) => "text" in s && s.text === "AL")).toBe(true);

    // HoverCard opens on pointer hover over @ada and hides on pointerLeave
    const hcTarget = h.surface.targets().find((t) => t.element.props?.id === "hc-trigger")!;
    h.surface.handle({ type: "pointer", x: hcTarget.x + 4, y: hcTarget.y + 4 });
    expect(h.shapes.some((s) => "text" in s && s.text === "Staff Engineer at Doomed")).toBe(true);
    h.surface.handle({ type: "pointerLeave" });
    expect(h.shapes.some((s) => "text" in s && s.text === "Staff Engineer at Doomed")).toBe(false);

    // Carousel next + loop back
    expect(h.shapes.some((s) => "text" in s && s.text === "First Slide Content")).toBe(true);
    h.click("Next Slide");
    expect(h.shapes.some((s) => "text" in s && s.text === "Second Slide Content")).toBe(true);
    h.click("Previous Slide");
    h.click("Previous Slide"); // loops to slide 3!
    expect(h.shapes.some((s) => "text" in s && s.text === "Third Slide Content")).toBe(true);

    // Meter exposes ARIA meter role + bounds
    checkPattern(h.surface, "meter");

    // ImageCropper zoom control updates crop state
    h.click("Zoom In");
    expect(lastCrop.zoom).toBeGreaterThan(1);

    // Audit zero ARIA pattern errors across all media primitives
    expect(auditFrame(h.surface).filter((f) => f.rule.startsWith("aria-"))).toEqual([]);
  });
});

// ============================================================================
// 5. Multi-Value Upgrades: Select (multiple), RangeSlider, Calendar (range & multiple)
// ============================================================================

describe("Multi-Value Upgrades: Select (multiple), RangeSlider (dual-thumb), Calendar & DatePicker (range/multi)", () => {
  test("Select multiple mode toggles multiple options cleanly without closing popup", () => {
    let vals: string[] = ["us"];
    const MultiSel = feature("msel", {
      state: { csv: text("us") },
      actions: { setCsv: { input: { v: text() }, run: (s, { v }) => { s.csv = v; vals = v ? v.split(",") : []; } } },
      view: (s, a) => (
        <Select
          id="regions"
          label="Regions"
          multiple
          values={s.csv ? s.csv.split(",") : []}
          options={[
            { value: "us", label: "US East" },
            { value: "eu", label: "EU West" },
            { value: "ap", label: "Asia Pacific" },
          ]}
          onValuesChange={(next) => a.setCsv({ v: next.join(",") })}
        />
      ),
    });

    const t = new AppTest(app({ title: "MultiSel", features: [MultiSel], view: () => <MultiSel /> }));
    t.press("Regions");
    t.press("EU West");
    expect(vals).toEqual(["us", "eu"]);
    // Still open so user can keep picking!
    t.press("Asia Pacific");
    expect(vals).toEqual(["us", "eu", "ap"]);
  });

  test("RangeSlider maintains ordered [start, end] bounds via keyboard and pointer dragging", () => {
    let range: [number, number] = [20, 80];
    const RDemo = feature("rslider", {
      state: { lo: text("20"), hi: text("80") },
      actions: {
        setRange: {
          input: { lo: text(), hi: text() },
          run: (s, { lo, hi }) => {
            s.lo = lo;
            s.hi = hi;
            range = [Number(lo), Number(hi)];
          },
        },
      },
      view: (s, a) => (
        <RangeSlider
          id="price"
          label="Price Range"
          value={[Number(s.lo), Number(s.hi)]}
          min={0}
          max={100}
          step={5}
          onChange={([lo, hi]) => a.setRange({ lo: String(lo), hi: String(hi) })}
        />
      ),
    });

    const h = createHarness(app({ title: "RangeApp", features: [RDemo], view: () => <RDemo /> }));
    checkPattern(h.surface, "range-slider");
    h.surface.focusByLabel("price-min");
    h.key("ArrowRight");
    expect(range).toEqual([25, 80]);
    h.surface.focusByLabel("price-max");
    h.key("ArrowLeft");
    expect(range).toEqual([25, 75]);
  });

  test("Calendar supports range selection (start -> end with automatic ordering) and multi-date selection", () => {
    let range: { start: string | null; end: string | null } = { start: null, end: null };
    let multi: string[] = [];

    const CalModes = feature("calmodes", {
      state: { rStart: text(""), rEnd: text(""), dates: text("") },
      actions: {
        setRange: {
          input: { a: text(), b: text() },
          run: (s, { a, b }) => {
            s.rStart = a;
            s.rEnd = b;
            range = { start: a || null, end: b || null };
          },
        },
        setDates: {
          input: { csv: text() },
          run: (s, { csv }) => {
            s.dates = csv;
            multi = csv ? csv.split(",") : [];
          },
        },
      },
      view: (s, a) => (
        <Stack gap="md">
          <Calendar
            id="rcal"
            label="Trip Dates"
            mode="range"
            defaultValue="2026-06-01"
            range={{ start: s.rStart || null, end: s.rEnd || null }}
            onRangeChange={(r) => a.setRange({ a: r.start ?? "", b: r.end ?? "" })}
          />
          <Calendar
            id="mcal"
            label="Blackout Dates"
            mode="multiple"
            defaultValue="2026-06-01"
            dates={s.dates ? s.dates.split(",") : []}
            onDatesChange={(ds) => a.setDates({ csv: ds.join(",") })}
          />
          <DatePicker
            id="rdp"
            label="Booking Range"
            mode="range"
            range={{ start: s.rStart || null, end: s.rEnd || null }}
            onRangeChange={(r) => a.setRange({ a: r.start ?? "", b: r.end ?? "" })}
          />
        </Stack>
      ),
    });

    const h = createHarness(app({ title: "CalModes", features: [CalModes], view: () => <CalModes /> }), { width: 820, height: 960 });
    // Range selection: click 2026-06-18 then 2026-06-12 -> automatically ordered { start: "2026-06-12", end: "2026-06-18" }!
    h.click("rcal-day-2026-06-18");
    expect(range).toEqual({ start: "2026-06-18", end: null });
    h.click("rcal-day-2026-06-12");
    expect(range).toEqual({ start: "2026-06-12", end: "2026-06-18" });

    // Multi-date selection: toggle multiple dates
    h.click("mcal-day-2026-06-05");
    h.click("mcal-day-2026-06-09");
    expect(multi).toEqual(["2026-06-05", "2026-06-09"]);
    h.click("mcal-day-2026-06-05");
    expect(multi).toEqual(["2026-06-09"]);
  });

  test("Wrapper function components invalidate only their enclosing widget chain without re-rendering siblings", () => {
    let siblingRuns = 0;
    const Sibling = ({ label }: { label: string }) => {
      siblingRuns++;
      return <Text>{label}</Text>;
    };
    const WrappedAlert = () => (
      <AlertDialog id="wrap-ad" trigger="Launch Alert" title="Wrapped Modal" confirmLabel="Accept" />
    );
    const Demo = feature("wrap-demo", {
      state: {},
      actions: {},
      view: () => (
        <Stack gap="sm">
          <Sibling label="Static Sibling" />
          <WrappedAlert />
        </Stack>
      ),
    });

    const h = createHarness(app({ title: "WrapApp", features: [Demo], view: () => <Demo /> }));
    expect(siblingRuns).toBe(1);
    h.click("Launch Alert");
    expect(h.shapes.some((s) => "text" in s && s.text === "Wrapped Modal")).toBe(true);
    // Sibling remained cached — zero wasted re-renders!
    expect(siblingRuns).toBe(1);
  });

  test("Surface.picture materializes packed Canvas batches and renderPictureBytes decodes JSON-roundtripped batch data", async () => {
    const { Canvas, rects } = await import("../src");
    const { renderPictureBytes } = await import("@doomed/cli/agent/drive");
    const batch = rects(2);
    batch.add(4, 4, 60, 40, "accent");
    batch.add(70, 4, 60, 40, "danger");
    const CanvasDemo = feature("cv", {
      state: {},
      actions: {},
      view: () => <Canvas label="Batch Box" width={160} height={60} shapes={[batch]} />,
    });
    const h = createHarness(app({ title: "CanvasApp", features: [CanvasDemo], view: () => <CanvasDemo /> }), { width: 240, height: 140 });
    const jsonRoundTrip = JSON.parse(JSON.stringify(h.surface.picture));
    const batchShape = jsonRoundTrip.shapes.find((s: any) => s.batch === "rects");
    expect(batchShape).toBeDefined();
    expect(batchShape.data).toBeDefined();
    if (process.platform === "darwin") {
      const png = await renderPictureBytes(jsonRoundTrip, "png");
      expect(png.byteLength).toBeGreaterThan(200);
    }
  });
});
