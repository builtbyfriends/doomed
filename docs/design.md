# Burger design

Burger is a framework for desktop apps. It's written in TypeScript and runs on Bun. Agents write the app code. People don't.

Burger has two main parts:

- **Updates:** An open app changes to a new version without a click or a restart. This part is built.
- **UI:** Agents build the UI in layers, and Burger enforces the rules of each layer. This part isn't built.

Burger supports only macOS for now.

## Updates (built)

`bun compile` compiles the app to one machine code executable. `burger dmg` puts it in a disk image, and a person installs the app from that image.

An open app has two processes:

- **The window process** shows the window. Updates don't replace it.
- **The app process** runs the app code and tells the window process what to draw. Updates replace it.

An update has these steps:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/update-dark.svg">
  <img src="images/update-light.svg" alt="Animation of the five steps of an update.">
</picture>

1. `burger publish` compiles the new version and finds the difference from the last version.
2. The update server sends the difference to each connected app. Other apps get it when they connect.
3. The app uses the difference to make the new executable. It doesn't change the installed app.
4. The new executable starts as a second app process.
5. The old app process stops and gives its `state` to the new one. The window stays open.

These rules apply:

- Each update applies only to the version before it. If an app is some versions behind, it downloads each update in order, then runs only the last one.
- `state` can contain only data that `structuredClone` can copy. For example, it can't contain functions.
- An app doesn't run an update unless the update was made with the app's private key.
- The app goes back to the last version that worked if an update:
  - doesn't load
  - takes more than 3 seconds to start
  - has an uncaught error or stops in its first 5 seconds.
- An update can't change the framework code in the window process or the settings in `burger.config.ts`. Those changes need a new installation.

At this time, an app has one window, draws only rectangles, and can't receive clicks or keys.

The [README](../README.md) gives the commands and the other limits.

## UI (not built)

Sections marked "proposed" aren't decided.

Burger draws all of the UI. It doesn't use native macOS controls.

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

Burger enforces this contract. An element can't use a style that isn't in the app's design system.

### Rules for each layer (proposed)

- **Tokens** are the only place for raw values, such as `#ff5a36`. The app must give a value for each token.
- **Foundations** use only tokens. They control focus, keyboard input and labels.
- **Components** use only foundations. They don't contain app state.
- **Features** use only components. Only features contain state and actions.
- **Screens** use only features. They don't contain state.

Burger checks the rules in the types, in the build and before it publishes an update. Agents can't turn off a rule. Each error gives the rule, the file and the correction.

### Tokens and foundations (proposed)

These are the proposed tokens:

| Group | Tokens |
| --- | --- |
| `color` | `background`, `surface`, `border`, `text`, `muted`, `accent`, `danger`, `success` |
| `space` | `xs`, `sm`, `md`, `lg`, `xl` |
| `text` | `sm`, `md`, `lg`, `xl` |
| `radius` | `sm`, `md` |
| `motion` | `fast`, `slow` |

These are the proposed foundations: `Text`, `Icon`, `Image`, `Surface`, `Stack`, `Grid`, `Scroll`, `Press`, `Choice` and `Input`.

A `Canvas` element is also proposed, for content that the foundations can't show, such as a map.

### App code (proposed)

A feature has state, actions and a view. The view uses JSX, but not React. All state is plain data, so an update can move it to the new version.

This example is a button that counts clicks:

```tsx
// components/button.tsx
export const Button = component({
  props: { label: text(), onPress: action() },
  view: (p) => (
    <Press label={p.label} onPress={p.onPress}>
      <Surface color="accent">
        <Text>{p.label}</Text>
      </Surface>
    </Press>
  ),
});

// features/counter.tsx
export const Counter = feature({
  state: { count: 0 },
  actions: { increment: (s) => { s.count++ } },
  view: (s, a) => <Button label={`Count: ${s.count}`} onPress={a.increment} />,
});

// screens/home.tsx
export const Home = screen({
  title: "Home",
  view: () => <Counter />,
});
```

`color="accent"` is a token name. `color="#ff5a36"` doesn't build.

### Agent and screen reader access (proposed)

An agent and a screen reader get the UI as text. Both use the same labels.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/views-dark.svg">
  <img src="images/views-light.svg" alt="Animation of a person who presses a button. The person sees the count change from 3 to 4. The agent reads count: 3 to 4. The screen reader says Count: 4, button.">
</picture>

An agent can read and operate an app while it runs:

- It calls actions by name, such as `increment`. It doesn't have to find and click a button.
- It gets a short outline of the state first, such as `messages: 10,000 items`. Then it asks for the data that it needs.
- After an action, it gets only what changed, such as `count: 3 → 4`.

Tests set a token limit for common agent tasks. Here, a token is a unit of text that a model reads, not a design token.

## Open questions

- Is the proposed state, actions and view model better than React?
- Which tokens and foundations are in the fixed sets?
- How do features share state?
- What happens to saved state when an update changes its structure?
