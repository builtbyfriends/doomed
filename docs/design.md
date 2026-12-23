# Doomed design

Doomed is a framework for desktop apps. It's written in TypeScript and runs on Bun. Agents write the app code. People don't.

Doomed has two main parts:

- **Updates:** An open app changes to a new version without a click or a restart.
- **UI:** Agents build the UI in layers, and Doomed enforces the rules of each layer.

## Updates

`bun compile` compiles the app to one machine code executable. `doomed dmg` puts it in a disk image, and a person installs the app from that image.

An open app has two processes:

- **The window process** shows the window and sends the app's requests. Updates replace it at the next launch.
- **The app process** runs the app code and tells the window process what to draw. Updates replace it while the app is open.

An update has these steps:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/update-dark.svg">
  <img src="images/update-light.svg" alt="Animation of the five steps of an update.">
</picture>

1. `doomed publish` compiles the new version and finds the difference from the last version.
2. The update server sends the difference to each connected app. Other apps get it when they connect.
3. The app uses the difference to make the new executable. It doesn't change the installed app.
4. The new executable starts as a second app process.
5. The old app process stops and gives its `state` to the new one. The window stays open.

At the next launch, the installed app continues as the newest executable. Then the window process is also new.

These rules apply:

- Each update applies only to the version before it. If an app is some versions behind, it downloads each update in order, then runs only the last one. If no updates lead from its version, it downloads the whole executable.
- The new version keeps the state, the fetched data, the requests that have no reply yet, and the position of the caret.
- A new field gets its first value. A field with another name or type keeps its value if the app says how. `doomed publish` stops if a change would lose state.
- An app doesn't run an update unless the update was made with the app's private key.
- The app goes back to the last version that worked if an update:
  - doesn't load
  - takes more than 3 seconds to start
  - has an uncaught error or stops in its first 5 seconds, also when it opens the window.
- An update can change the app code, the framework, the settings in `doomed.config.ts` and Bun.
- An update waits until the next launch if it changes Bun or the messages between the two processes.

The [README](../README.md) gives the commands.

## UI

Doomed draws all of the UI. It doesn't use native macOS controls.

### Layers

An app has five layers. Each layer is composed from the layer before it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/layers-dark.svg">
  <img src="images/layers-light.svg" alt="Tokens make foundations. Foundations make a button. The button makes a counter feature. The feature makes a screen.">
</picture>

| Layer | Contents | What agents can do |
| --- | --- | --- |
| Tokens | Design values, such as colors and spacing | Change the values, but not add tokens |
| Foundations | Basic elements, such as text and surfaces | Change how they look, but not add foundations |
| Components | Reusable elements, such as a button | Create and change them |
| Features | One task in the app, such as a counter | Create and change them |
| Screens | Features arranged on a page | Create and change them |

The set of tokens is fixed so that agents can't add a token for each value that they want.

Doomed enforces this contract. An element can't use a style that isn't in the app's design system.

### Tokens

| Group | Tokens |
| --- | --- |
| `color` | `background`, `surfaceLow`, `surface`, `surfaceHigh`, `control`, `border`, `borderStrong`, `text`, `muted`, `accent`, `info`, `warning`, `danger`, `success`, `focusRing` (supports `oklch()` / `oklchOver()`, with automatic M3 `on*Container` readable inks) |
| `space` | `xs`, `sm`, `md`, `lg`, `xl` |
| `text` | `xs`, `sm`, `md`, `lg`, `xl` |
| `radius` | `sm`, `md`, `lg`, `full` |
| `motion` | `fast` (150 ms), `normal` (200 ms), `slow` (300 ms) + `spring` presets (`spatial`, `effects`, `gentle`) |

Each color has a value for the light theme and a value for the dark theme. The app follows the theme of the computer, or always uses one theme.

An app sets its own values in `doomed.config.ts`. A token without a value there keeps the value from Doomed:

```ts
design: {
  color: { accent: { light: 0x7a1fa2, dark: 0xd9a6f0 } },
  radius: { sm: 4 },
},
```

These rules apply:

- Doomed calculates the other colors from the tokens, such as the text on a button.
- `doomed check` finds colors that people can't read, and gives the correction.
- Doomed draws no shadows and no gradients, because they take time to draw.

### App code

App code doesn't use React. A feature has state, actions and a view. The view uses JSX.

This example is a button that counts clicks:

```tsx
// features/counter.tsx
export const Counter = feature("counter", {
  state: { count: number() },
  actions: { increment: { run: (s) => { s.count++; } } },
  view: (s, a) => <Press label={`Count: ${s.count}`} onPress={() => a.increment()} />,
});
```

These rules apply:

- State is plain data, and each field has a type. The app saves it, and the next launch continues with it.
- Only the actions of a feature change its state. Other features can read the state and call the actions.
- App code doesn't wait. Shared domain data uses `defineSync` normalized collections, synchronous optimistic mutators with rebase-on-sync, durable `bun:sqlite` (desktop) / IndexedDB (web) outbox persistence, and optional ephemeral real-time presence with 120 FPS multiplayer cursors:

```tsx
const Product = collection("products", { name: text(), stock: number() });
const sync = defineSync({
  collections: { products: Product },
  presence: { cursors: true, state: { name: text() } },
  mutators: {
    rename: { input: { id: text(), name: text() }, run: (tx, { id, name }) => tx.products.patch(id, { name }) },
  },
});
```

- A feature can have checks, which are rules that must always be true. Checks run during development, tests, and exploration, and are stripped automatically from production `build`, `dmg`, `publish`, and `web` bundles.

[AGENTS.md](../packages/doomed/AGENTS.md) describes all parts of a feature.

### Agent and screen reader access

An agent and a screen reader get the UI from the same semantic intent tree and labels:

- **Agents** read a live Markdown map (`doomed map`, `doomed drive map`, or `doomed_map` via `doomed mcp`) showing the screen, state, and available actions, record verified sessions into deterministic tests (`doomed assert` + `doomed save-test`), and capture headless PNG/JPEG snapshots (`doomed shot`) or animated GIF clips (`doomed clip`) at any tick.
- **Screen readers** read the same labels directly via native macOS VoiceOver (`NSAccessibility` elements created lazily when assistive tech queries the view) and accessible HTML/ARIA attributes in `doomed web` browser bundles.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/views-dark.svg">
  <img src="images/views-light.svg" alt="Animation of a person who presses a button. The person sees the count change from 3 to 4. The agent reads count: 3 to 4. The screen reader says Count: 4, button.">
</picture>

## Agent tools

Each click, key, reply and timer is one step in a log. The same steps always give the same state. Thus an agent can go back to each step and see the screen, the state and what changed:

```
$ doomed press "Add Mug"
#4 shop.add {"id":"p1"}
    shop.cart: added [0] {"id":"p1","quantity":1}
```

- An open app records its log. `doomed open` replays it without the server.
- Tests use the app as a person does, but without a window or a clock. Each test takes some milliseconds.
- `doomed explore` uses the app at random. If a check fails, it gives the shortest list of steps that causes the failure.
- `doomed check` finds app code that can't be replayed, such as `Date.now()`, and gives the correction.

## Open questions

These parts of the UI aren't decided. Each possible answer below can change.

### Which rules does each layer have?

These are possible rules:

- **Tokens** are the only place for raw values, such as `#ff5a36`. Doomed has a value for each token, and the app can change it.
- **Foundations** use only tokens. They control focus, keyboard input and labels.
- **Components** use only foundations. They don't contain app state.
- **Features** use only components. Only features contain state and actions.
- **Screens** use only features. They don't contain state.

Doomed could check the rules in the types, in the build and before it publishes an update. Agents couldn't turn off a rule. Each error would give the rule, the file and the correction.

### Which foundations are in the fixed set?

These are possible foundations: `Text`, `Icon`, `Image`, `Surface`, `Stack`, `Grid`, `Scroll`, `Press`, `Choice` and `Input`.

A `Canvas` element could show content that the foundations can't, such as a map.

### Which tokens does motion have?

When something can move, a `motion` group could have `fast` and `slow`.
