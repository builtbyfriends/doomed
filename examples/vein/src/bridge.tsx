// Bridge & Incidents feature: clearly labeled full-width Carbon forms for server config, crash ingestion, and release linking.
import { Banner, Card, Choice, FieldRow, Grid, Input, Press, Scroll, Stack, Surface, TextArea, choice, feature, text } from "doomed";
import { FormField } from "./components/form-field";
import { shortSha } from "./components/helpers";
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
          s.error = "Server URL cannot be empty";
          return;
        }
        mutate.setServerUrl({ serverUrl: trimmed });
        s.error = "";
        s.statusMessage = `Connected target set to ${trimmed}`;
      },
    },
    usePresetUrl: {
      input: { url: text() },
      run: (s, { url }, { mutate }) => {
        s.serverUrlInput = url;
        mutate.setServerUrl({ serverUrl: url });
        s.error = "";
        s.statusMessage = `Switched Vein endpoint to ${url}`;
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
          s.error = "Bundle ID, App ID, and Crash Reason are required to ingest an incident.";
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
        s.statusMessage = `Ingested ${s.incidentChannel} crash incident against ${bundleId}`;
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
          s.error = "Release link requires a valid Bundle ID, App ID, and positive release version.";
          return;
        }
        mutate.linkRelease({ bundleId, app, version });
        s.error = "";
        s.statusMessage = `Linked ${app} v${version} -> ${bundleId}`;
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
    "status and error banners are mutually exclusive": (s) => !(s.error.length > 0 && s.statusMessage.length > 0),
  },
  view: (s, a, db) => {
    const meta = db.serverMeta.get("primary");
    const bundles = db.bundles.all();
    const bundleChoices = bundles.map((b) => b.id);
    const activeIncidentBundle = s.incidentBundleId && db.bundles.has(s.incidentBundleId) ? s.incidentBundleId : bundleChoices[0] ?? "";
    const activeLinkBundle = s.linkBundleId && db.bundles.has(s.linkBundleId) ? s.linkBundleId : bundleChoices[0] ?? "";

    return (
      <Scroll label="Bridge & Incidents Scroll" height="fill">
        <Surface color="surfaceLow" border="none" radius="none" padding="md" label="Bridge & Incidents">
          <Stack gap="lg">
            {s.error && <Banner title="Bridge Error" message={s.error} color="danger" />}
            {s.statusMessage && <Banner title="Bridge Updated" message={s.statusMessage} color="success" />}

            <Card
              title="Vein Control Plane Connection"
              subtitle="Target live Vein Blood server bridged by bun run api (train ticks, quarantine, crash incidents, release links)"
              label="Connection Card"
            >
              <Stack gap="md">
                <Stack gap="xs">
                  <FieldRow label="Active Endpoint" value={meta?.serverUrl ?? s.serverUrlInput} />
                  <FieldRow label="Engine" value={meta?.engine ?? "vein-live-git-ssh-bsqlite"} />
                </Stack>
                <FormField label="VEIN SERVER URL">
                  <Input
                    label="Vein Server URL"
                    width="fill"
                    value={s.serverUrlInput}
                    onChange={(url) => a.setServerUrlInput({ url })}
                    onSubmit={() => a.saveServerUrl()}
                  />
                </FormField>
                <Stack direction="row" gap="sm" label="Server Presets">
                  <Press label="Save Endpoint" color="accent" onPress={() => a.saveServerUrl()} />
                  <Press label="Use Production (vein.buildwithfriends.dev)" variant="outline" onPress={() => a.usePresetUrl({ url: "https://vein.buildwithfriends.dev" })} />
                  <Press label="Use Local (127.0.0.1:7420)" variant="outline" onPress={() => a.usePresetUrl({ url: "http://127.0.0.1:7420" })} />
                </Stack>
              </Stack>
            </Card>

            <Card
              title="Ingest Doomed Crash Incident"
              subtitle="Feeds a canary or trial crash with deterministic recording.jsonl into Vein Quarantine (POST /incidents/doomed)"
              label="Incident Ingest Card"
            >
              <Stack gap="md">
                {bundleChoices.length > 0 && (
                  <FormField label="TARGET BUNDLE">
                    <Choice label="Incident target bundle" value={activeIncidentBundle} options={bundleChoices} onChange={(value) => a.setIncidentField({ field: "bundleId", value })} />
                  </FormField>
                )}
                <Grid columns={2} gap="md">
                  <FormField label="APP ID">
                    <Input label="App ID" width="fill" value={s.incidentApp} onChange={(value) => a.setIncidentField({ field: "app", value })} />
                  </FormField>
                  <FormField label="RELEASE VERSION">
                    <Input label="Release Version" width="fill" value={s.incidentVersion} onChange={(value) => a.setIncidentField({ field: "version", value })} />
                  </FormField>
                </Grid>
                <Grid columns={2} gap="md">
                  <FormField label="CHANNEL">
                    <Choice label="Channel" value={s.incidentChannel} options={[...CHANNELS]} onChange={(value) => a.setIncidentField({ field: "channel", value })} />
                  </FormField>
                  <FormField label="FAILURE STAGE">
                    <Choice label="Stage" value={s.incidentStage} options={[...STAGES]} onChange={(value) => a.setIncidentField({ field: "stage", value })} />
                  </FormField>
                </Grid>
                <FormField label="CRASH REASON">
                  <Input label="Crash Reason" placeholder="e.g. Trial failed: invariant check failed on offline reconnect" width="fill" value={s.incidentReason} onChange={(value) => a.setIncidentField({ field: "reason", value })} />
                </FormField>
                <FormField label="EXPLORE REPLAY TOKEN (OPTIONAL)">
                  <Input label="Explore Replay Token" placeholder="Optional dm1_... replay token" width="fill" value={s.incidentToken} onChange={(value) => a.setIncidentField({ field: "token", value })} />
                </FormField>
                <FormField label="DETERMINISTIC RECORDING JSONL (OPTIONAL)">
                  <TextArea label="Deterministic Recording JSONL" placeholder="Optional redacted recording.jsonl lines for doomed open" value={s.incidentRecording} rows={3} onChange={(value) => a.setIncidentField({ field: "recording", value })} />
                </FormField>
                <Press label="Ingest Crash Incident" variant="solid" color="danger" onPress={() => a.submitIncident()} />
              </Stack>
            </Card>

            <Card
              title="Link Doomed Release to Vein Bundle"
              subtitle="Registers (app, version) to bundle_id (POST /releases/link) so reverse crash sync maps canary crashes automatically"
              label="Release Link Card"
            >
              <Stack gap="md">
                {bundleChoices.length > 0 && (
                  <FormField label="TARGET BUNDLE">
                    <Choice label="Link target bundle" value={activeLinkBundle} options={bundleChoices} onChange={(value) => a.setLinkField({ field: "bundleId", value })} />
                  </FormField>
                )}
                <Grid columns={2} gap="md">
                  <FormField label="RELEASE APP ID">
                    <Input label="Release App ID" width="fill" value={s.linkApp} onChange={(value) => a.setLinkField({ field: "app", value })} />
                  </FormField>
                  <FormField label="RELEASE BUILD VERSION">
                    <Input label="Release Build Version" width="fill" value={s.linkVersion} onChange={(value) => a.setLinkField({ field: "version", value })} />
                  </FormField>
                </Grid>
                <FieldRow label="Target Commit" value={activeLinkBundle ? shortSha(db.bundles.get(activeLinkBundle)?.commitSha ?? activeLinkBundle) : "none"} />
                <Press label="Link Release" variant="outline" onPress={() => a.submitReleaseLink()} />
              </Stack>
            </Card>
          </Stack>
        </Surface>
      </Scroll>
    );
  },
});
