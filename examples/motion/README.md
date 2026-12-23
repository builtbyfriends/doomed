# Motion Studio (`examples/motion`)

Interactive showcase for Doomed's agent motion intelligence, perceptual auditing, and legible physics-driven pointer control.

## Views

- **Choreography**: Compare a calm coherent priority-queue insert (`0` directional entropy, `1` common-fate cluster, `0` crossings) against a chaotic 6-card opposing scatter (high directional entropy + mid-flight crossings).
- **Springs**: Compare `crisp`, `balanced`, `expressive`, and under-damped `jelly` springs on a live `Canvas` with real-time overshoot and mid-flight reversal.
- **Pointer**: Live obstacle course (`Start Pad` → `Hazard Distractor` → `Goal Pad`), Fitts's-Law target pair, shifting `Moving Target`, and a `Drag Pad` canvas for testing `doomed drive move`, `hover`, and `drag`.

## Try it with Agent Tools

```sh
cd examples/motion
bun run check                              # types, rules, layout/a11y audit, tests, explore

# 1. Capture a Motion X-Ray PNG + choreography report for calm vs chaotic transitions
bunx doomed reset
bunx doomed press "Insert Banner"
bunx doomed motion dist/calm-xray.png      # chronophotograph + spacing dots + extrema filmstrip
bunx doomed motion-gallery dist/gallery.png # compare crisp / balanced / expressive / reduced

bunx doomed press "Scatter Grid"
bunx doomed motion dist/chaos-xray.png     # highlights crossing rings & high directional entropy
bunx doomed audit --motion                 # flags motion-chaos and motion-crossing

# 2. Drive the live window with a legible physics Agent Cursor
bun run start                              # in terminal 1
bunx doomed drive choose "Studio View" pointer
bunx doomed drive move "Start Pad" --pace 1
bunx doomed drive move "Goal Pad" --pace 1 # curves cleanly around Hazard Distractor
bunx doomed drive drag "Drag Pad" "24,24" "360,110" --pace 1
```
