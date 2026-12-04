import assert from "node:assert/strict";
import test from "node:test";
import { checkWriterText } from "../src/arc/answer-checks.js";

const scores = [{ tool: "get_status", label: "Scored on 219 test lots (September 2026)", rows: [{ defect: "PRINT", r2: 0.6404, sampleCount: 219 }] }];

test("written text may have up to three sentences and no more", () => {
  const sentence = "Print scores 0.64.";
  assert.equal(checkWriterText([sentence, sentence, sentence].join(" "), scores), null);
  assert.equal(checkWriterText([sentence, sentence, sentence, sentence].join(" "), scores), "ANSWER_SHAPE");
});

test("written text with markup, a list or a line break is rejected", () => {
  assert.equal(checkWriterText("Print scores 0.64.", scores), null);
  for (const written of ["**Print** scores 0.64.", "- Print scores 0.64.", "Print scores 0.64.\nIt is modeled.", "Print | 0.64", "[Print](x) scores 0.64."]) {
    assert.equal(checkWriterText(written, scores), "ANSWER_SHAPE", written);
  }
});

// ARC-FIN-UX-20: Arc answers use the product wording, so written text with a retired word falls back.
test("written text with retired wording falls back to the template", () => {
  for (const written of [
    "Print scores 0.64 on 219 modeled lots.", "Print scores 0.64 on modelled lots.", "Print is a model estimate of 0.64.",
    "Print scores 0.64 in this prototype.", "Print scores 0.64 on simulated lots.", "Print scores 0.64 on synthetic lots.",
    "Print scores 0.64 in the demo.", "Print scores 0.64 on sample data.", "Print scores 0.64, an illustrative figure.",
  ]) assert.equal(checkWriterText(written, scores), "ANSWER_WORDING", written);
  assert.equal(checkWriterText("Print scores 0.64 on 219 test lots.", scores), null);
});
