import { test } from "doomed/test";

test("Bridge ingests a Doomed crash incident into Quarantine and links a release version", (t) => {
  t.press("Bridge & Incidents");
  t.sees("Vein Control Plane Connection");

  // Switch server URL preset
  t.press("Use Local (127.0.0.1:7420)");
  t.sees("http://127.0.0.1:7420", "Connection Card");

  // Ingest a crash incident against the verified app bundle -> auto-quarantines with replay artifact
  t.choose("Incident target bundle", "bnd_xxh64_3d48442d8423233d");
  t.type("Crash Reason", "Trial panic in timeline renderer");
  t.type("Explore Replay Token", "dm1_timeline_crash_seed9");
  t.press("Ingest Crash Incident");
  t.sees("Ingested canary crash incident against bnd_xxh64_3d48442d8423233d");

  // Link a Doomed release to the bundle
  t.choose("Link target bundle", "bnd_xxh64_91a2bc70f1148e02");
  t.type("Release Build Version", "1798061234567");
  t.press("Link Release");
  t.sees("Linked dev.buildwithfriends.app v1798061234567");

  // Verify the ingested bundle is now Quarantined with its replay token
  t.press("Quarantine & HIL");
  t.press("ba5ac6bf06 · app");
  t.sees("Quarantined", "Bundle Inspector");
  t.press("Replay");
  t.sees("dm1_timeline_crash_seed9");
});
