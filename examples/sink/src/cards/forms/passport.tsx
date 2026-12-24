// One file of the right kind and size.
import { feature, FileInput, IconButton, list, number, record, Stack, Text, text } from "doomed";
import { Column, Ends, IconTile, TwoLines } from "../../components/parts";

const sizeOf = (bytes: number) => (bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} kB` : `${(bytes / 1_000_000).toFixed(1)} MB`);

export const Passport = feature("forms-passport", {
  state: { files: list(record({ name: text(), size: number() })) },
  actions: {
    set: { input: { files: list(record({ name: text(), size: number() })) }, run: (s, { files }) => { s.files = files; } },
    remove: { run: (s) => { s.files = []; } },
  },
  view: (s, a) => {
    const [file] = s.files;
    return (
      <Column maxWidth={270}>
        <Text size="sm" weight="medium">Passport photo page</Text>
        {file ? (
          <Ends
            start={<Stack direction="row" gap="sm" align="center"><IconTile name="file-pdf-fill" color="accent" fill={0xfde4da} /><TwoLines title={file.name} detail={`${sizeOf(file.size)} · ready to send`} /></Stack>}
            end={<IconButton id="passport-remove" icon="x" label={`Remove ${file.name}`} onPress={() => a.remove()} />}
          />
        ) : (
          <FileInput id="passport" label="Drop a scan here" accept={["image/*", ".pdf"]} maxBytes={10_000_000} multiple={false} hint="" files={s.files} onFilesChange={(files) => a.set({ files: files.map(({ name, size }) => ({ name, size })) })} />
        )}
        <Text size="xs" color="muted">JPG, PNG or PDF, up to 10 MB.</Text>
      </Column>
    );
  },
});
