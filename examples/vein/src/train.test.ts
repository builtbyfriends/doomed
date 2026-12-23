import { test } from "doomed/test";

test("Train overview renders domain LKGR status and running a Tier-2 tick verifies admitted bundles", (t) => {
  t.sees("Train Overview");
  t.sees("ba5ac6bf06", "Domain app");
  t.sees("1 pending", "Domain app");

  t.press("Tick Train");
  t.sees("f409c12ab8", "Domain app");
  t.sees("Verified 1 bundle(s) and advanced LKGR", "Tick History");
});

test("Clicking a domain card jumps to Bundles filtered to that domain and audits cleanly", (t) => {
  t.press("Inspect blood bundles");
  t.sees("Domain: blood");
  t.sees("a12c88ef00", "Bundle List");

  const findings = t.audit();
  t.equal(findings.filter((f) => f.severity === "error").length, 0);
});
