# Vein (`examples/vein`)

A desktop and browser app for a **Vein** server (`builtbyfriends/vein`), which checks changes after they land and takes out the ones that fail.

- **Overview:** what needs attention, the last good version of each project, and the last checks. `Check now` starts a check.
- **Changes:** search and filter them. Open one for its checks, conversation, diff and replay, and to start a fix, ask a person, park it or abandon it.
- **Crashes and releases:** report a crash of a release, link a release to a change, and set the server.

The colors and square corners are from the IBM Carbon Design System, in `src/tokens.ts`.

## Run
```sh
# The server that connects the app to Vein. It uses https://vein.buildwithfriends.dev, or example data in mock mode.
bun run api
VEIN_MODE=mock bun run api

# The desktop or browser app
bun run dev
bun run dev:web

# Every check
bun run check
bun run doc:lint
```
