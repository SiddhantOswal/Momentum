// The status route says how each model may be used, so screens do not fix that in their text.
import assert from "node:assert/strict";
import test from "node:test";
import modelAcceptanceConfig from "../config/model-acceptance.json" with { type: "json" };
import { getStatus, publicStatus } from "../src/commands/status.js";
import { createServicePorts } from "../src/service-ports.js";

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
