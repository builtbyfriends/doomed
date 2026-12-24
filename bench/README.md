# Measuring performance

`bun bench` opens the same app made with Doomed and with other frameworks, uses each one with real keys and scrolling, and times what the display shows. It only runs on a Mac.

```sh
bun run bench:headless      # ~2s zero-window state, reactivity, sync & 5k-row benchmark (--save updates baseline)
bun run bench:fast          # ~17s Doomed-only AOT benchmark (no Screen Recording needed, opens a window)
bun run bench:fast --save   # save current run as the fast-bench baseline
bun bench                   # all frameworks (requires Screen Recording + Accessibility)
bun bench doomed control    # only these
bun bench --keep-builds     # don't build again what is already built
bun bench --rounds 4        # more measurements
```

The apps open in front and the mouse moves, so leave the Mac alone while it runs. The program that you start it from needs the Screen Recording and Accessibility permissions.

The app is dark and has two inputs and a list of 5,000 rows. One input changes the heading. The other filters the list.

| Measurement | |
| --- | --- |
| Launch | From opening the app until its content is on the display |
| Key press to screen | From a key press until the display shows the new heading |
| Filter 5,000 rows | From a key press until the display shows the new list |
| Scrolling | New frames in each second, and the share of frames that came late |
| Memory, CPU | All processes of the app together, with its web views and GPU helpers |
| Download | The app in a `.dmg`, packed in the same way for each framework |

## Moving squares

`bun bench:fps` finds how much each framework can move before it drops frames. It types sevens in the first input of the same app, and each seven doubles the number of moving squares, from 250 to 32,000. It counts the new frames that the display shows. It also measures how long squares still move after the key press that stops them, because an app that can't keep up can show what it got seconds ago. Each app draws the squares with the framework's own way to draw many shapes, and moves them as often as the framework allows. Results are saved in `results/fps/`. macOS's web view, which Tauri and Electrobun use, shows at most 60 frames in each second.

## Notes

- `control` is a bare AppKit app that does almost nothing. It shows how much comes from macOS and from this method.
- Electron, Tauri and Electrobun show the same React page, which only renders the rows in view.
- `blood` needs Blood 0.0.19 in the `PATH`: `sh install.sh --version 0.0.19`, with the [installer](https://github.com/anomalyco/blood/blob/v0.0.19/tools/install/install.sh) from its repository.
- Each run is saved in `results/`. The end of the output compares Doomed with the run before, and leaves out differences that are smaller than the usual noise.
