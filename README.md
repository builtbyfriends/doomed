# Doomed

[![A developer asks an AI for a blue button, gets everything else, and spirals into the Doomed logo](docs/media/doomed-ink.webp)](docs/media/doomed-ink.mp4)

[Watch it with sound](docs/media/doomed-ink.mp4) (1 minute, loud)

A framework for native desktop apps, written only in TypeScript for Bun. An app installs from a `.dmg` and then updates itself while it is open: no button, no download prompt, no restart. The app's code is machine code, both as installed and after every update. There is no webview and no Rust, Swift or C to build.

It needs Bun 1.5 or later (`bun upgrade`).

Here a shop goes from version 1 to version 10 while it is open, in the same window and with the same cart ([video](docs/media/shop-v1-to-v10.mp4)):

[![A small shop gets nine updates while it is open. Each adds a feature, and the window never closes](docs/media/shop-v1-to-v10.webp)](docs/media/shop-v1-to-v10.mp4)

## Speed

The same app, with two inputs and a list of 5,000 rows, made with each framework. Times are from the display, and lower is better except for frames. The best of each row is bold.

| | Doomed | Electron | Tauri | Electrobun | SwiftUI | Rune | Blood |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Launch | 199 ms | 308 ms | 352 ms | 391 ms | 385 ms | 274 ms | **189 ms** |
| Key press to screen | 20 ms | 19 ms | 22 ms | 24 ms | 24 ms | **17 ms** | **17 ms** |
| Slowest 5% of key presses | 28 ms | 21 ms | 27 ms | 26 ms | 28 ms | **20 ms** | 21 ms |
| Filter 5,000 rows | 19 ms | 25 ms | 24 ms | 26 ms | 36 ms | 20 ms | **17 ms** |
| Scrolling, frames per second | **120** | **120** | 116 | 117 | 116 | 116 | 119 |
| Scrolling, late frames | **0%** | 0.4% | 3.7% | 2.8% | 3.2% | 3.2% | 0.7% |
| CPU while scrolling | 33% | 54% | 63% | 55% | 30% | 27% | **15%** |
| Memory after use | 94 MB | 260 MB | 385 MB | 384 MB | **35 MB** | 168 MB | 169 MB |
| Download | 18.9 MB | 130.6 MB | 1.9 MB | 33.5 MB | **0.07 MB** | 15.3 MB | 1.0 MB |

**Ahead:** Doomed launches faster than all but Blood, scrolls without late frames, and uses about a third of Electron's memory.

**Behind:** Rune, Blood and Electron show a key press sooner. SwiftUI, Rune and Blood use less CPU while scrolling. SwiftUI uses much less memory, and its apps, Tauri's and Blood's are much smaller to download.

**Many moving shapes are the weakest part.** Doomed moves 2,000 squares at 120 frames per second, 4,000 at about 110, 8,000 at about 62 and 32,000 at 13. With 32,000, Rune and Blood stay above 115. Electron and SwiftUI reach 120 there too, but not in every run or at every number of squares. Tauri and Electrobun stay at 60, the limit of the macOS web view.

Measured on an Apple M5 Pro with a 120 Hz display. Blood was measured in a later run than the others, and differences of a few milliseconds are within the noise. In the test with squares, Doomed's Mac was charging and the others ran on battery. [bench/](bench/README.md) explains the tests, and [bench/results/](bench/results) has every run.

## Making an app

An app is a config file and a module with an `app`. `examples/shop` is a complete one, and `examples/board` has a long list and a drawing for an agent to use while it is open. [AGENTS.md](packages/doomed/AGENTS.md) explains the app code.

```ts
// doomed.config.ts
import { defineConfig } from "doomed";

export default defineConfig({
  id: "com.example.hello",
  name: "Hello",
  version: "1.0.0",
  entry: "src/app.tsx",
  server: "https://api.example.com",
  window: { width: 640, height: 480 },
  updates: { server: "https://updates.example.com" },
});
```

```tsx
// src/app.tsx
import { app, feature, number, Press } from "doomed";

const Counter = feature("counter", {
  state: { count: number() },
  actions: { increment: { run: (s) => { s.count++; } } },
  view: (s, a) => <Press label={`Count: ${s.count}`} onPress={() => a.increment()} />,
});

export default app({ title: "Hello", features: [Counter], view: () => <Counter /> });
```

An app is built in layers, each from the one before it. [docs/design.md](docs/design.md) has the rules.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/layers-dark.svg">
  <img src="docs/images/layers-light.svg" alt="Tokens make foundations. Foundations make a button. The button makes a counter feature. The feature makes a screen.">
</picture>

By design, people, agents and screen readers use the same labels:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/views-dark.svg">
  <img src="docs/images/views-light.svg" alt="Animation of a person who presses a button. The person sees the count change from 3 to 4. The agent reads count: 3 to 4. The screen reader says Count: 4, button.">
</picture>

`tsconfig.json` needs `"jsx": "react-jsx"` and `"jsxImportSource": "doomed"`.

| Command | |
| --- | --- |
| `doomed start` | Build the app and open it |
| `doomed build` | Build the app as one executable in `dist/` |
| `doomed dmg` | Package the app for macOS as a disk image in `dist/` |
| `doomed server` | Run the update server |
| `doomed publish` | Push what changed in the app's code to every installed app |
| `doomed check` | Check the types, the rules and the tests, and use the app at random |

`doomed` lists the commands that agents use to run and investigate an app without its window.

[docs/features.md](docs/features.md) lists every feature.

## Trying the sample

```sh
bun install
cd examples/shop
bun run api              # the shop's own server. Leave this running
bun run server           # the update server, in another terminal. Leave this running too
bun run start            # in a third terminal: build Shop and open it
bun run publish-update   # in a fourth, after changing the code in src/
```

`examples/growing-shop` has ten versions of a small shop. `bun run record` there opens the first and pushes the others to it, and on macOS keeps the pictures of the window.

`examples/square` is the smallest app, and draws its own shapes. `bun run dmg` there makes a disk image to install it from.

`bun run test` in the main folder needs a desktop. On macOS the windows open far off screen, without a Dock icon or taking focus, so nothing gets in your way. `DOOMED_HIDDEN=0 bun run test` shows them. On Linux, `xvfb-run bun test` keeps the windows off your screen. `bun packages/doomed/test/measure.ts` prints the size and speed of updates.

## How updates work

An open app is two processes. One has the window, draws, and sends the app's requests. It stays the same until the app closes. The other runs the app's code, compiled ahead of time, and tells the first what to draw.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/update-dark.svg">
  <img src="docs/images/update-light.svg" alt="Animation of the five steps of an update.">
</picture>

1. `doomed publish` compiles the app's next executable, and signs and sends only the difference from the one before it.
2. The app keeps a connection to the server, so it gets the difference at once. In the background it makes the next executable from the one it has, saves it next to the app's data, and checks that it is exactly what was signed.
3. It starts the new executable as a second process, without a window. Once that is ready, the old code stops, hands over its `state`, and the new code continues in the same window.

At the next launch, the installed app continues as the newest executable, so that also has the window. Thus an update replaces everything: the app's code, the framework, `doomed.config.ts` and Bun. The installed app itself is never changed. An executable only has the parts of Bun that the app uses, and an update brings along any others that it needs.

- **Updates apply in order.** Each only fits the version before it. An app that is several versions behind downloads each one, and then runs the last. It downloads the whole executable instead if that is smaller, or if no updates lead from its version.
- **Most updates apply at once.** Only one that changes Bun, or how the two processes talk, waits until the next launch.
- **State is carried over**, with the fetched data, the requests that have no reply yet, and what someone is typing.
- **Broken updates are undone.** If an update can't load, takes over 3 seconds to start, or has an error or crashes in its first 5 seconds, the version before it comes back. This is the same for a version that fails when it opens the window. The next update still applies.
- **A bad connection changes nothing.** The app keeps running what it has, and continues when it reconnects.
- **Only you can send updates.** An app's first build makes a key pair in `keys/`. Apps only run code signed with that private key. The server only has the public key, so someone who breaks into it still can't send code to your users.
- Nothing announces an update, unless `updates.showSteps` is on, as in the sample. Then the title bar shows each step for long enough to read.

**Back up `keys/update-private.pem` and `releases/`, and keep the key out of git.** `releases/` has the executables that the next update is the difference from, about 20 MB each, and `state.json`, the state of each version. If you know that nobody has a build, you can delete its file there, which makes publishing faster. Without the key, installed apps can't be updated. Without `releases/`, they download the next version whole, and `doomed publish` can't tell if people would lose state.

## Saved state

An app saves its state in its data folder within 250 ms of a change, and when it closes. The next launch continues with it. `doomed publish` compares the state with that of each version that you built or published before. It stops if people would lose something, and [names each field and how to keep it](packages/doomed/AGENTS.md#saved-state).

## Releasing for macOS

By default the app is signed without a certificate, so macOS blocks it on other Macs until the user allows it in System Settings. For a release that opens normally, with a Developer ID certificate from a paid Apple Developer account:

```sh
xcrun notarytool store-credentials doomed   # once
MAC_SIGN_IDENTITY="Developer ID Application: …" MAC_NOTARY_PROFILE=doomed doomed dmg
```

Set `MAC_SIGN_IDENTITY` for `doomed publish` too, so that updates are signed like the app.

## Rules for publishing and app code

- Publish from each kind of computer that has the app, such as Apple silicon Macs and Linux. Bun only compiles for the kind it runs on.
- Don't change `id` in `doomed.config.ts`, and don't change the key. Installed apps only accept updates with the ones that they have.
- Put the update server behind a proxy that has HTTPS.
- Don't use `eval` or `new Function` in app code, because code that is made while the app runs is slow. Don't use `toString()` of a function either, because apps don't contain source text.
