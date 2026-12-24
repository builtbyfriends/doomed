// A right click opens the menu of a file.
import { choice, ContextMenu, feature, list, Press, Stack, Surface, Text, text } from "doomed";
import { Action, Column, Ends, Labeled } from "../../components/parts";

const FILES = ["Dockerfile", "deploy.yml", "schema.prisma", "README.md"];

export const FileTree = feature("overlays-file-tree", {
  state: { files: { ...list(text()), first: FILES }, note: text("Right-click a file") },
  actions: {
    act: {
      input: { what: choice(["open", "copy", "duplicate", "trash"]), file: text() },
      run: (s, { what, file }, { ui }) => {
        if (what === "open") s.note = `Opened ${file}`;
        else if (what === "copy") {
          s.note = `Copied infra/${file}`;
          ui.copy(`infra/${file}`);
        } else if (what === "duplicate") {
          const dot = file.lastIndexOf(".");
          const twin = dot > 0 ? `${file.slice(0, dot)}-copy${file.slice(dot)}` : `${file}-copy`;
          if (!s.files.includes(twin)) s.files.splice(s.files.indexOf(file) + 1, 0, twin);
          s.note = `Duplicated ${file}`;
        } else {
          s.files = s.files.filter((other) => other !== file);
          s.note = `Moved ${file} to trash`;
        }
      },
    },
    restore: { run: (s) => { s.files = [...FILES]; s.note = "Right-click a file"; } },
  },
  view: (s, a) => (
    <Column maxWidth={262}>
      <Ends start={<Labeled icon="folder-fill" mono>infra</Labeled>} end={<Text size="xs" color="muted" role="status">{s.note}</Text>} />
      <Surface border="none" shadow="md" padding="xs"><Stack gap="none">
        {s.files.map((file) => (
          <ContextMenu
            key={file}
            id={`file-${file}`}
            label={file}
            items={[
              { heading: file },
              { id: "open", label: "Open", icon: "file", onSelect: () => a.act({ what: "open", file }) },
              { id: "copy", label: "Copy path", icon: "copy", onSelect: () => a.act({ what: "copy", file }) },
              { id: "duplicate", label: "Duplicate", icon: "file-code", onSelect: () => a.act({ what: "duplicate", file }) },
              { divider: true },
              { id: "trash", label: "Move to trash", icon: "trash", color: "danger", onSelect: () => a.act({ what: "trash", file }) },
            ]}
          >
            <Press label={file} variant="ghost" width="fill" compact onPress={() => a.act({ what: "open", file })}><Labeled icon="file-code-fill" mono tint="muted">{file}</Labeled></Press>
          </ContextMenu>
        ))}
      </Stack></Surface>
      {s.files.length === 0 && <Action variant="outline" label="Restore files" onPress={() => a.restore()} />}
    </Column>
  ),
});
