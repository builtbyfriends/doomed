# `packages/doomed/cli`

The `doomed` CLI binary (`cli/index.ts`), build/packaging commands, HMR dev server, MCP stdio server, and headless agent tooling.

| Group | Files |
| :--- | :--- |
| **Entry & project** | `index.ts` (command router), `project.ts` (`doomed.config.ts` loader), `flags.ts` (`doomed flags`), `mcp.ts` (compact 5-tool MCP server) |
| **Dev & builds** | `dev.ts`, `dev-child.ts`, `watch.ts`, `build.ts`, `compile.ts`, `strip-checks.ts`, `web.ts` |
| **Signing, packaging & delivery** | `dmg.ts`, `info-plist.ts`, `sign.ts`, `keychain.ts`, `keys.ts`, `publish.ts`, `releases.ts`, `saved-shape.ts` |
| **Headless agent & verification** | [`agent/`](agent/README.md) (`check`, `test`, `explore`, `chaos`, `outline`, `map`, `audit`, `drive`, `guide`, `doc-lint`) |
