# `@doomed/code`

Components that show code. They use the logic of [Pierre](https://github.com/pierrecomputer/pierre) (`@pierre/diffs`, `@pierre/trees`), and Doomed draws them on the Mac and on the web.

```tsx
import { Diff, FileTree, highlighter } from "@doomed/code";
import typescript from "@shikijs/langs-precompiled/typescript";

const code = highlighter([typescript]);

<FileTree id="files" label="Files" search files={FILES} selected={s.path} onSelect={(path) => a.show({ path })} />
<Diff path={s.path} before={before} after={after} code={code} onLine={({ side, line }) => a.comment({ side, line })} />
```

Install it next to `doomed`, such as `"@doomed/code": "file:../doomed/packages/code"`.

[`examples/review`](../../examples/review/) uses both, with comments between the lines.

## `Diff`

| Prop | |
| :--- | :--- |
| `path` | The file's name. It also says which language the code is |
| `before`, `after` | The file's content, or use `patch` |
| `patch` | A Git patch. Lines that aren't in it can't be opened |
| `code` | From `highlighter()`. Without it, the code has no colors |
| `layout` | `unified` (default), `split` or `blended`: the file as it is now, where an edited line is one row and removed lines are a thin line between two rows. A press on either shows the old code |
| `nameRemoved` | For `blended`: gets removed lines and says what they were, such as `icon imports` |
| `context` | How many lines around a change show (default 3) |
| `notes` | `{ side, line, content }[]`: elements under a line |
| `onLine` | Makes the line numbers buttons, named `Line 12` and `Old line 12` |
| `id` | Necessary when one screen has two diffs with the same `path` |

## `FileTree`

| Prop | |
| :--- | :--- |
| `files` | Paths, or `{ path, status }` with a Git status. Keep the list outside the view, so that the tree isn't built again |
| `selected`, `onSelect` | The file that shows |
| `search` | Adds an input that filters the files |
| `open` | Folders that are open at first: `all` (default) or `none` |

## `highlighter`

Name each language that the app shows. Other languages show without colors, and only the named ones are in the app. Code longer than 100,000 characters has no colors. For other colors than Doomed's 6, pass `{ scopes }` and draw the names it gives back yourself. `editsOf` finds the edited lines of a change.
