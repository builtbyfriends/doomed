// Reports a crash of a release, says which change is in a release, and sets the server.
import { Button, Choice, Grid, Input, Scroll, Select, Stack, Surface, Text, TextArea, Toaster, choice, feature, text, type Node } from "doomed";
import { veinSync } from "./sync";

const CHANNELS = ["canary", "lkgr", "stable"] as const;
const STAGES = ["trial", "opening", "load"] as const;

export const Bridge = feature("bridge", {
  sync: veinSync,
  state: {
    serverUrlInput: text("https://vein.buildwithfriends.dev"),
    incidentBundleId: text(""),
    incidentApp: text("dev.buildwithfriends.app"),
    incidentVersion: text("1798059100000"),
    incidentChannel: choice(CHANNELS, "canary"),
    incidentStage: choice(STAGES, "trial"),
    incidentReason: text(""),
    incidentToken: text(""),
    incidentRecording: text(""),
    linkBundleId: text(""),
    linkApp: text("dev.buildwithfriends.app"),
    linkVersion: text("1798059100000"),
    statusMessage: text(""),
    error: text(""),
  },
  actions: {
    setServerUrlInput: {
      input: { url: text() },
      run: (s, { url }) => {
        s.serverUrlInput = url;
        s.error = "";
      },
    },
    saveServerUrl: {
      run: (s, _, { mutate }) => {
        const trimmed = s.serverUrlInput.trim();
        if (!trimmed) {
          s.statusMessage = "";
          s.error = "Enter the address of the server";
          return;
        }
        mutate.setServerUrl({ serverUrl: trimmed });
        s.error = "";
        s.statusMessage = `The server is now ${trimmed}`;
      },
    },
    setIncidentField: {
      input: {
        field: choice(["bundleId", "app", "version", "channel", "stage", "reason", "token", "recording"] as const),
        value: text(),
      },
      run: (s, { field, value }) => {
        if (field === "bundleId") s.incidentBundleId = value;
        else if (field === "app") s.incidentApp = value;
        else if (field === "version") s.incidentVersion = value;
        else if (field === "channel" && (value === "canary" || value === "lkgr" || value === "stable")) s.incidentChannel = value;
        else if (field === "stage" && (value === "trial" || value === "opening" || value === "load")) s.incidentStage = value;
        else if (field === "reason") s.incidentReason = value;
        else if (field === "token") s.incidentToken = value;
        else if (field === "recording") s.incidentRecording = value;
        s.error = "";
      },
    },
    submitIncident: {
      run: (s, _, { db, mutate }) => {
        const bundleId = s.incidentBundleId.trim() || db.bundles.all()[0]?.id || "";
        const app = s.incidentApp.trim();
        const reason = s.incidentReason.trim();
        if (!bundleId || !app || !reason) {
          s.statusMessage = "";
          s.error = "Enter the app and what went wrong";
          return;
        }
        const version = Number.parseInt(s.incidentVersion.trim(), 10) || 0;
        mutate.ingestIncident({
          bundleId,
          app,
          version,
          channel: s.incidentChannel,
          stage: s.incidentStage,
          reason,
          exploreToken: s.incidentToken.trim(),
          recordingJsonl: s.incidentRecording.trim(),
        });
        s.incidentReason = "";
        s.incidentToken = "";
        s.incidentRecording = "";
        s.error = "";
        s.statusMessage = "Crash reported";
      },
    },
    setLinkField: {
      input: {
        field: choice(["bundleId", "app", "version"] as const),
        value: text(),
      },
      run: (s, { field, value }) => {
        if (field === "bundleId") s.linkBundleId = value;
        else if (field === "app") s.linkApp = value;
        else if (field === "version") s.linkVersion = value;
        s.error = "";
      },
    },
    submitReleaseLink: {
      run: (s, _, { db, mutate }) => {
        const bundleId = s.linkBundleId.trim() || db.bundles.all()[0]?.id || "";
        const app = s.linkApp.trim();
        const version = Number.parseInt(s.linkVersion.trim(), 10) || 0;
        if (!bundleId || !app || version <= 0) {
          s.statusMessage = "";
          s.error = "Enter the app and a version";
          return;
        }
        mutate.linkRelease({ bundleId, app, version });
        s.error = "";
        s.statusMessage = `Linked version ${version}`;
      },
    },
    dismiss: {
      run: (s) => {
        s.statusMessage = "";
        s.error = "";
      },
    },
  },
  onRejected: (s, rejection) => {
    if (rejection.name === "ingestIncident" || rejection.name === "linkRelease" || rejection.name === "setServerUrl") {
      s.error = rejection.error;
      s.statusMessage = "";
    }
  },
  checks: {
    "There is one message at a time": (s) => !(s.error.length > 0 && s.statusMessage.length > 0),
  },
  view: (s, a, db) => {
    const bundles = db.bundles.all();
    const changes = bundles.map((b) => ({ value: b.id, label: b.intent }));
    const chosen = (id: string) => (db.bundles.has(id) ? id : (bundles[0]?.id ?? ""));

    return (
      <Surface color="surface" border="none" radius="none" width="fill" height="fill" padding={{ x: "xl", y: "lg" }} label="Crashes and releases">
        <Scroll height="fill">
          <Stack gap="lg" divided maxWidth={600}>
            <Part title="Report a crash" detail="Takes the change out until someone fixes it.">
              <Field label="Change">
                <Select id="crash-change" label="Change that crashed" value={chosen(s.incidentBundleId)} options={changes} onChange={(value) => a.setIncidentField({ field: "bundleId", value })} />
              </Field>
              <Field label="What went wrong">
                <Input label="What went wrong" width="fill" value={s.incidentReason} onChange={(value) => a.setIncidentField({ field: "reason", value })} />
              </Field>
              <Grid columns={2} gap="md">
                <Field label="App">
                  <Input label="App that crashed" width="fill" value={s.incidentApp} onChange={(value) => a.setIncidentField({ field: "app", value })} />
                </Field>
                <Field label="Version">
                  <Input label="Version that crashed" width="fill" value={s.incidentVersion} onChange={(value) => a.setIncidentField({ field: "version", value })} />
                </Field>
                <Field label="Channel">
                  <Choice label="Channel" value={s.incidentChannel} options={[...CHANNELS]} onChange={(value) => a.setIncidentField({ field: "channel", value })} />
                </Field>
                <Field label="When it crashed">
                  <Choice label="When it crashed" value={s.incidentStage} options={[...STAGES]} onChange={(value) => a.setIncidentField({ field: "stage", value })} />
                </Field>
              </Grid>
              <Field label="Replay token (optional)">
                <Input label="Replay token" placeholder="dm1_…" width="fill" value={s.incidentToken} onChange={(value) => a.setIncidentField({ field: "token", value })} />
              </Field>
              <Field label="Recording (optional)">
                <TextArea label="Recording" placeholder="Lines from recording.jsonl" value={s.incidentRecording} rows={3} onChange={(value) => a.setIncidentField({ field: "recording", value })} />
              </Field>
              <Button label="Report crash" color="accent" onPress={() => a.submitIncident()} />
            </Part>
            <Part title="Link a release" detail="Later crashes of this version go to the change.">
              <Field label="Change">
                <Select id="release-change" label="Change in the release" value={chosen(s.linkBundleId)} options={changes} onChange={(value) => a.setLinkField({ field: "bundleId", value })} />
              </Field>
              <Grid columns={2} gap="md">
                <Field label="App">
                  <Input label="App of the release" width="fill" value={s.linkApp} onChange={(value) => a.setLinkField({ field: "app", value })} />
                </Field>
                <Field label="Version">
                  <Input label="Version of the release" width="fill" value={s.linkVersion} onChange={(value) => a.setLinkField({ field: "version", value })} />
                </Field>
              </Grid>
              <Button label="Link release" variant="outline" onPress={() => a.submitReleaseLink()} />
            </Part>
            <Part title="Server" detail={`Connected to ${db.serverMeta.get("primary")?.serverUrl ?? "nothing"}`}>
              <Input label="Address of the server" width="fill" value={s.serverUrlInput} onChange={(url) => a.setServerUrlInput({ url })} onSubmit={() => a.saveServerUrl()} />
              <Button label="Use this server" variant="outline" onPress={() => a.saveServerUrl()} />
            </Part>
          </Stack>
        </Scroll>
        <Toaster
          id="bridge-message"
          toasts={s.error ? [{ id: "error", message: s.error, color: "danger" }] : s.statusMessage ? [{ id: "status", message: s.statusMessage, color: "success" }] : []}
          onDismiss={() => a.dismiss()}
        />
      </Surface>
    );
  },
});

function Part({ title, detail, children }: { title: string; detail: string; children: Node }) {
  return (
    <Stack gap="md" label={title}>
      <Stack gap="none">
        <Text size="lg" role="heading">{title}</Text>
        <Text size="sm" color="muted">{detail}</Text>
      </Stack>
      {children}
    </Stack>
  );
}

function Field({ label, children }: { label: string; children: Node }) {
  return (
    <Stack gap="xs">
      <Text size="sm" color="muted">{label}</Text>
      {children}
    </Stack>
  );
}
