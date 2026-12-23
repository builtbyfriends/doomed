// Layer 1 interactive feature: exercises every core Doomed foundation + Layer 1 arbitration.
import {
  Canvas,
  Card,
  Choice,
  circles,
  Divider,
  feature,
  flag,
  Grid,
  Icon,
  Image,
  Input,
  lines,
  Link,
  list,
  number,
  Press,
  rects,
  Scroll,
  Stack,
  Surface,
  Text,
  text,
  TextArea,
  type DragEvent,
  type PressEvent,
} from "doomed";

const SAMPLE_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAJDUlEQVR4nBXOweY6DQBA0f/TfYs2LdokRVGUJGYxpChmUZIURYliFkOSYhYliVnMok0vch/ifn7nCc6//ypYqGCxgqUKlitYrWC9gq0KdirYq2BQwbCCwwqOKxhVcFbBRQVXFdxWcF/BYwXjCiYVvFTwVsG0gs8KviuYVTCv4LeCvwr++6+GhRoWa1iqYbmG1RrWa9iqYaeGvRoGNQxrOKzhuIZRDWc1XNRwVcNtDfc1PNYwrmFSw0sNbzVMa/is4buGWQ3zGn5r+Kv9BRpYaGCxgaUGlhtYbWC9ga0GdhrYa2DQwLCBwwaOGxg1cNbARQNXDdw2cN/AYwPjBiYNvDTw1sC0gc8GvhuYNTBv4LeBv8ZfoImFJhabWGpiuYnVJtab2Gpip4m9JgZNDJs4bOK4iVETZ01cNHHVxG0T9008NjFuYtLESxNvTUyb+Gziu4lZE/Mmfpv4a/4F2lhoY7GNpTaW21htY72NrTZ22thrY9DGsI3DNo7bGLVx1sZFG1dt3LZx38ZjG+M2Jm28tPHWxrSNzza+25i1MW/jt42/9l+gi4UuFrtY6mK5i9Uu1rvY6mKni70uBl0Muzjs4riLURdnXVx0cdXFbRf3XTx2Me5i0sVLF29dTLv47OK7i1kX8y5+u/jr/gX6WOhjsY+lPpb7WO1jvY+tPnb62Otj0Mewj8M+jvsY9XHWx0UfV33c9nHfx2Mf4z4mfbz08dbHtI/PPr77mPUx7+O3j7/+XyDAQoDFAEsBlgOsBlgPsBVgJ8BegEGAYYDDAMcBRgHOAlwEuApwG+A+wGOAcYBJgJcAbwGmAT4DfAeYBZgH+A3wF/wFQiyEWAyxFGI5xGqI9RBbIXZC7IUYhBiGOAxxHGIU4izERYirELch7kM8hhiHmIR4CfEWYhriM8R3iFmIeYjfEH/hX2CAhQEWB1gaYHmA1QHWB9gaYGeAvQEGAwwHOBzgeIDRAGcDXAxwNcDtAPcDPA4wHmAywMsAbwNMB/gc4HuA2QDzAX4H+Bv8BUZYGGFxhKURlkdYHWF9hK0RdkbYG2EwwnCEwxGORxiNcDbCxQhXI9yOcD/C4wjjESYjvIzwNsJ0hM8RvkeYjTAf4XeEv9FfYIKFCRYnWJpgeYLVCdYn2JpgZ4K9CQYTDCc4nOB4gtEEZxNcTHA1we0E9xM8TjCeYDLBywRvE0wn+Jzge4LZBPMJfif4m/wFIixEWIywFGE5wmqE9QhbEXYi7EUYRBhGOIxwHGEU4SzCRYSrCLcR7iM8RhhHmER4ifAWYRrhM8J3hFmEeYTfCH/RX2CKhSkWp1iaYnmK1SnWp9iaYmeKvSkGUwynOJzieIrRFGdTXExxNcXtFPdTPE4xnmIyxcsUb1NMp/ic4nuK2RTzKX6n+Jv+BeZYmGNxjqU5ludYnWN9jq05dubYm2Mwx3COwzmO5xjNcTbHxRxXc9zOcT/H4xzjOSZzvMzxNsd0js85vueYzTGf43eOv/lfYImFJRaXWFpieYnVJdaX2FpiZ4m9JQZLDJc4XOJ4idESZ0tcLHG1xO0S90s8LjFeYrLEyxJvS0yX+Fzie4nZEvMlfpf4W/4F1lhYY3GNpTWW11hdY32NrTV21thbY7DGcI3DNY7XGK1xtsbFGldr3K5xv8bjGuM1Jmu8rPG2xnSNzzW+15itMV/jd42/9V9gg4UNFjdY2mB5g9UN1jfY2mBng70NBhsMNzjc4HiD0QZnG1xscLXB7Qb3GzxuMN5gssHLBm8bTDf43OB7g9kG8w1+N/jb/AV2WNhhcYelHZZ3WN1hfYetHXZ22NthsMNwh8MdjncY7XC2w8UOVzvc7nC/w+MO4x0mO7zs8LbDdIfPHb53mO0w3+F3h7/dX+CAhQMWD1g6YPmA1QPWD9g6YOeAvQMGBwwPODzg+IDRAWcHXBxwdcDtAfcHPB4wPmBywMsBbwdMD/g84PuA2QHzA34P+Dv8BU5YOGHxhKUTlk9YPWH9hK0Tdk7YO2FwwvCEwxOOTxidcHbCxQlXJ9yecH/C4wnjEyYnvJzwdsL0hM8Tvk+YnTA/4feEv9NfIMZCjMUYSzGWY6zGWI+xFWMnxl6MQYxhjMMYxzFGMc5iXMS4inEb4z7GY4xxjEmMlxhvMaYxPmN8x5jFmMf4jfEX/wUSLCRYTLCUYDnBaoL1BFsJdhLsJRgkGCY4THCcYJTgLMFFgqsEtwnuEzwmGCeYJHhJ8JZgmuAzwXeCWYJ5gt8Ef8lf4IyFMxbPWDpj+YzVM9bP2Dpj54y9MwZnDM84POP4jNEZZ2dcnHF1xu0Z92c8njE+Y3LGyxlvZ0zP+Dzj+4zZGfMzfs/4O/8Frli4YvGKpSuWr1i9Yv2KrSt2rti7YnDF8IrDK46vGF1xdsXFFVdX3F5xf8XjFeMrJle8XPF2xfSKzyu+r5hdMb/i94q/61/gjoU7Fu9YumP5jtU71u/YumPnjr07BncM7zi84/iO0R1nd1zccXXH7R33dzzeMb5jcsfLHW93TO/4vOP7jtkd8zt+7/i7/wVSLKRYTLGUYjnFaor1FFspdlLspRikGKY4THGcYpTiLMVFiqsUtynuUzymGKeYpHhJ8ZZimuIzxXeKWYp5it8Uf+lf4IGFBxYfWHpg+YHVB9Yf2Hpg54G9BwYPDB84fOD4gdEDZw9cPHD1wO0D9w88PjB+YPLAywNvD0wf+Hzg+4HZA/MHfh/4e/wFXlh4YfGFpReWX1h9Yf2FrRd2Xth7YfDC8IXDF45fGL1w9sLFC1cv3L5w/8LjC+MXJi+8vPD2wvSFzxe+X5i9MH/h94W/11/gg4UPFj9Y+mD5g9UP1j/Y+mDng70PBh8MPzj84PiD0QdnH1x8cPXB7Qf3Hzx+MP5g8sHLB28fTD/4/OD7g9kH8w9+P/j7/AUyLGRYzLCUYTnDaob1DFsZdjLsZRhkGGY4zHCcYZThLMNFhqsMtxnuMzxmGGeYZHjJ8JZhmuEzw3eGWYZ5ht8Mf9lfIMdCjsUcSzmWc6zmWM+xlWMnx16OQY5hjsMcxzlGOc5yXOS4ynGb4z7HY45xjkmOlxxvOaY5PnN855jlmOf4zfGX4/86vg11WGVnwQAAAABJRU5ErkJggg==";

export const Foundations = feature("foundations", {
  state: {
    sampleText: text(""),
    secretText: text("s3cr3t"),
    notes: text("Line 1 — Shift+Enter adds a newline.\nCmd+Z undoes edits."),
    density: text("comfortable"),
    clicks: number(0),
    lastMod: text("none"),
    hovered: flag(false),
    dragInfo: text("Drag the pad (slop = 4px)"),
    linkLog: text("Click link to test safe URL handler"),
    strokes: list(list(number())),
    rovingActive: text("One"),
  },
  actions: {
    setSample: { input: { v: text() }, run: (s, { v }) => { s.sampleText = v; } },
    setSecret: { input: { v: text() }, run: (s, { v }) => { s.secretText = v; } },
    setNotes: { input: { v: text() }, run: (s, { v }) => { s.notes = v; } },
    setDensity: { input: { v: text() }, run: (s, { v }) => { s.density = v; } },
    click: {
      input: { mods: text() },
      run: (s, { mods }) => {
        s.clicks++;
        s.lastMod = mods || "none";
      },
    },
    setHover: { input: { v: flag() }, run: (s, { v }) => { s.hovered = v; } },
    setDragInfo: { input: { v: text() }, run: (s, { v }) => { s.dragInfo = v; } },
    setLinkLog: { input: { v: text() }, run: (s, { v }) => { s.linkLog = v; } },
    startStroke: { input: { x: number(), y: number() }, run: (s, { x, y }) => { s.strokes.push([x, y]); } },
    addPoint: {
      input: { x: number(), y: number() },
      run: (s, { x, y }) => {
        const last = s.strokes.at(-1);
        if (last) last.push(x, y);
      },
    },
    clearCanvas: { run: (s) => { s.strokes = []; } },
    setRoving: { input: { v: text() }, run: (s, { v }) => { s.rovingActive = v; } },
  },
  checks: {
    "clicks never go negative": (s) => s.clicks >= 0,
  },
  view: (s, a) => {
    const packedRects = rects(3);
    packedRects.add(10, 10, 42, 18, "accent");
    packedRects.add(60, 10, 42, 18, "success");
    packedRects.add(110, 10, 42, 18, "warning");
    const packedCircles = circles(2);
    packedCircles.add(176, 19, 9, "info");
    packedCircles.add(202, 19, 9, "danger");
    const packedLines = lines(1);
    packedLines.add(10, 38, 210, 38, 2, "muted");
    const canvasShapes = [
      packedRects,
      packedCircles,
      packedLines,
      ...s.strokes.map((pts) => ({ points: pts, stroke: 2.5, color: "accent" as const })),
    ];

    const fmtMods = (ev?: PressEvent) => {
      if (!ev) return "none";
      const parts = [ev.shift && "shift", ev.mod && "mod", ev.alt && "alt"].filter(Boolean);
      return parts.length > 0 ? parts.join("+") : "none";
    };

    return (
      <Stack gap="md" label="Layer 1 Foundations">
        <Card title="Text, Icons, Image & Link" subtitle="Typography scale, vector icons, decoded PNG, and safe URL link">
          <Stack gap="xs">
            <Stack direction="row" gap="md" align="center">
              <Text size="xs" color="muted">xs muted</Text>
              <Text size="sm" weight="medium">sm medium</Text>
              <Text size="md" weight="bold">md bold</Text>
              <Text size="lg" color="accent">lg accent</Text>
              <Text size="sm" mono color="info">mono_code()</Text>
            </Stack>
            <Stack direction="row" gap="sm" align="center">
              <Icon name="inbox" size={16} color="accent" label="Inbox Icon" />
              <Icon name="bot" size={16} color="info" label="Bot Icon" />
              <Icon name="check" size={16} color="success" label="Check Icon" />
              <Icon name="clock" size={16} color="warning" label="Clock Icon" />
              <Image src={SAMPLE_PNG} label="Gradient Sample" width={36} height={36} radius="md" fit="cover" />
              <Link
                href="https://example.com"
                label="Open Example Link"
                onOpen={(href) => a.setLinkLog({ v: `Intercepted safe URL: ${href}` })}
              />
              <Text size="xs" color="muted">{s.linkLog}</Text>
            </Stack>
          </Stack>
        </Card>

        <Card title="Surface Tones, Grid & Independent Scroll" subtitle="Semantic surface tokens, multi-column grid, and clipped scroll box">
          <Grid columns={4} gap="xs">
            <Surface color="surfaceLow" padding="xs"><Text size="xs">surfaceLow</Text></Surface>
            <Surface color="surfaceHigh" padding="xs"><Text size="xs">surfaceHigh</Text></Surface>
            <Surface color="accent" padding="xs"><Text size="xs">accent tint</Text></Surface>
            <Surface color="success" padding="xs"><Text size="xs">success tint</Text></Surface>
          </Grid>
          <Scroll id="l1-scroll" label="Mini Scroll" maxHeight={84} gap="xs">
            {Array.from({ length: 8 }, (_, i) => (
              <Text key={i} size="xs">{`Independent Scroll Row ${i + 1}`}</Text>
            ))}
          </Scroll>
        </Card>

        <Card title="Press Variants, Inputs, TextArea, Choice & Canvas" subtitle="Interactive base controls + click modifiers + GPU/2D Canvas batches">
          <Stack gap="sm">
            <Stack direction="row" gap="xs" align="center">
              <Press
                id="inc-clicks"
                label="Increment Clicks"
                color="accent"
                onPress={(ev) => a.click({ mods: fmtMods(ev) })}
              />
              <Press label="Outline" variant="outline" onPress={(ev) => a.click({ mods: fmtMods(ev) })} />
              <Press label="Ghost" variant="ghost" onPress={(ev) => a.click({ mods: fmtMods(ev) })} />
              <Press label="Solid Danger" variant="solid" color="danger" onPress={(ev) => a.click({ mods: fmtMods(ev) })} />
              <Press label="Disabled" disabled onPress={() => {}} />
              <Text size="sm" mono>{`Clicks: ${s.clicks} (mods: ${s.lastMod})`}</Text>
            </Stack>

            <Stack direction="row" gap="sm" align="center">
              <Input label="Sample Input" placeholder="Type anything..." value={s.sampleText} onChange={(v) => a.setSample({ v })} />
              <Input label="Secret Field" secure value={s.secretText} onChange={(v) => a.setSecret({ v })} />
              <Choice
                label="Density"
                value={s.density}
                options={["comfortable", "compact"]}
                onChange={(v) => a.setDensity({ v })}
              />
              <Text size="xs" color="muted">{`Density: ${s.density}`}</Text>
            </Stack>

            <TextArea label="Multiline Notes" rows={2} value={s.notes} onChange={(v) => a.setNotes({ v })} />

            <Stack direction="row" gap="md" align="center">
              <Canvas
                label="Sketch Pad"
                width={230}
                height={80}
                shapes={canvasShapes}
                onStart={({ x, y }) => a.startStroke({ x, y })}
                onMove={({ x, y }) => a.addPoint({ x, y })}
              />
              <Stack gap="xs">
                <Text size="sm">{`${s.strokes.length} ${s.strokes.length === 1 ? "stroke" : "strokes"} drawn`}</Text>
                <Press label="Clear Sketch" variant="outline" compact onPress={() => a.clearCanvas()} />
              </Stack>
            </Stack>
          </Stack>
        </Card>

        <Card title="Layer 1 Arbitration: Gesture Arena, Hover, Cursors & Roving Focus" subtitle="Click vs drag slop, pointer hover callbacks, and single-Tab-stop roving group">
          <Stack direction="row" gap="md" align="center">
            <Press
              id="drag-pad"
              label="Drag Pad"
              variant="outline"
              cursor="grab"
              dragSlop={4}
              onPress={() => a.setDragInfo({ v: "Click won (moved < 4px slop)" })}
              onHoverChange={(h) => a.setHover({ v: h })}
              onDragStart={(e: DragEvent) => a.setDragInfo({ v: `Drag start dx=${Math.round(e.dx)}` })}
              onDragMove={(e: DragEvent) => a.setDragInfo({ v: `Dragging dx=${Math.round(e.dx)} dy=${Math.round(e.dy)} rx=${e.ratioX.toFixed(2)}` })}
              onDragEnd={(e) => a.setDragInfo({ v: e.cancelled ? "Drag cancelled" : `Drag end dx=${Math.round(e.dx)} dy=${Math.round(e.dy)}` })}
            />
            <Text size="xs" mono>{`${s.dragInfo} · ${s.hovered ? "hovered" : "idle"}`}</Text>
          </Stack>
          <Divider />
          <Stack direction="row" gap="xs" align="center" roving="horizontal" label="Roving Group">
            {["One", "Two", "Three"].map((item) => (
              <Press
                key={item}
                label={`Rove ${item}`}
                variant={s.rovingActive === item ? "solid" : "outline"}
                selected={s.rovingActive === item}
                onPress={() => a.setRoving({ v: item })}
              />
            ))}
            <Text size="xs" color="muted">{`Single Tab stop · active: ${s.rovingActive}`}</Text>
          </Stack>
        </Card>
      </Stack>
    );
  },
});
