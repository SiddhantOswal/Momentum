// A retried Gemini call must leave an Arc turn with the same outcome as a call that worked first time.
import assert from "node:assert/strict";
import test from "node:test";
import { VERTEX_FAULTS, vertexFunctionCallResponse } from "../src/mock-agents.js";
import { action, arcTurns, text } from "../evals/support/arc-turns.js";

const status = () => vertexFunctionCallResponse([{ name: "get_status" }]);
const question = text("How reliable is the warp model?");

for (const refusals of [1, 2]) {
  test(`a data question still gets its written answer after ${refusals} refused router request(s)`, async () => {
    let writes = 0;
    const arc = arcTurns({
      router: [...Array(refusals).fill(VERTEX_FAULTS.http_429), status()],
      renderTemplate: () => "Template.",
      writer: async () => { writes += 1; return { outcome: "shown", text: "Written." }; },
    });
    const { frames, turn } = await arc.post(question);
    assert.equal(frames.at(-1).type, "run.completed");
    assert.equal(writes, 1);
    assert.equal(turn.summary.writerOutcome, "shown");
    assert.equal(arc.vertexRequests.length, refusals + 1);
    assert.equal(arc.reservations.length, refusals + 2, "every router request and the writer are charged");
    assert.equal(turn.summary.attempts, 2, "the turn counts calls, the budget counts requests");
  });

  test(`a Gemini tool still runs after ${refusals} refused router request(s)`, async () => {
    let classified = 0;
    const arc = arcTurns({
      router: [...Array(refusals).fill(VERTEX_FAULTS.http_429),
        vertexFunctionCallResponse([{ name: "diagnose_approved_photo", args: { photoId: "photo-01" } }])],
      services: {
        getApprovedPhotos: async () => ({ ok: true, photos: [{ id: "photo-01", label: "Approved photo 1" }] }),
        classifyApprovedPhoto: async () => { classified += 1; return { ok: true, photoId: "photo-01", label: "CRACK" }; },
      },
    });
    await arc.post(action("list_approved_photos"));
    const { frames } = await arc.post(text("Check approved photo 1"));
    assert.ok(!frames.some(({ type }) => type === "step.blocked"), JSON.stringify(frames));
    assert.equal(classified, 1);
  });
}
