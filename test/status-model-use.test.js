// The status route says how each model may be used, so screens do not fix that in their text.
import assert from "node:assert/strict";
import test from "node:test";
import modelAcceptanceConfig from "../config/model-acceptance.json" with { type: "json" };
import { getStatus, publicStatus } from "../src/commands/status.js";
import { createServicePorts } from "../src/service-ports.js";
import { RETIRED_WORDING } from "../src/product-wording.js";

test("the status response carries each model's recorded use class", () => {
  const status = getStatus({}, {
    env: {}, servicePorts: createServicePorts({}), modelAcceptanceConfig, executionMode: "offline", hackathonAuth: { enabled: false, configured: false },
    supervisorAuthenticator: { enabled: false, configured: false },
    approvalAuthorizationConfigured: false, jobSheetPersistenceAvailable: false, jobCreationAvailable: false,
  });
  assert.deepEqual(status.modelUse, Object.fromEntries(Object.entries(modelAcceptanceConfig.targetUse).map(([defect, use]) => [defect, use.useClass])));
  assert.equal(status.modelUse.CRACK, "advisory");
  assert.deepEqual(publicStatus(status).modelUse, status.modelUse, "a screen without a session words the models the same way");
});

// ARC-FIN-UX-20: status text is product wording. Keys stay as they are, so only values are read;
// upper-case enum values such as HACKATHON_DEMO are identifiers, not text.
test("no status text uses retired wording", () => {
  const status = getStatus({}, {
    env: { USTAAD_AUTH_MODE: "FIREBASE_SESSION" }, servicePorts: createServicePorts({}), modelAcceptanceConfig, executionMode: "live-service",
    hackathonAuth: { enabled: false, configured: false }, supervisorAuthenticator: { enabled: true, configured: false },
    approvalAuthorizationConfigured: false, jobSheetPersistenceAvailable: false, jobCreationAvailable: false,
  });
  const texts = [];
  const walk = (value) => {
    if (typeof value === "string") { if (!/^[A-Z0-9_:]+$/.test(value)) texts.push(value); }
    else if (value && typeof value === "object") Object.values(value).forEach(walk);
  };
  walk(status);
  assert.ok(texts.some((text) => text.includes("219 test lots from September 2026")), "the model notes are read");
  assert.ok(texts.includes("monthly lot history"), "the integration names are read");
  assert.deepEqual(texts.filter((text) => RETIRED_WORDING.test(text)), []);
});
