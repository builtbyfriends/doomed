// Shows code changes and file trees. Pierre's packages work out what to show, and Doomed's elements show it, so it's the same in a window and on the web.
export { Diff, type DiffNote, type DiffProps, type DiffSide } from "./diff";
export { editsOf, type LineEdit } from "./blend";
export { FileTree, type FileTreeProps, type TreeFile } from "./file-tree";
export { type CodeRun, type Highlighter, highlighter, type HighlighterOptions, type Language } from "./highlight";
