import { VertexGeminiError } from "../google-cloud/vertex-gemini-client.js";

const text = { type: "STRING" };
const REPLY_SCHEMA = Object.freeze({
  type: "OBJECT",
  properties: {
    sentences: {
      type: "ARRAY",
      items: { type: "OBJECT", properties: { group: text, text }, required: ["group", "text"] },
    },
  },
  required: ["sentences"],
});

/**
 * The page summary request (ADR-0017). The caller passes each fact's ID, group and description,
 * never its phrase, so no value or order text leaves the server. The reply is returned unread:
 * the turn runner checks it before any of it is stored. The client is the unwrapped Vertex
 * client; the runner puts the budget wrapper and the caller context around this function.
 */
export function createArcSummarizer({ client } = {}) {
  if (typeof client?.generateContent !== "function") throw new TypeError("A Gemini client is required.");
  return async function summarize({ facts, signal, onUsage }) {
    const content = await client.generateContent({
      role: "summary",
      contents: [{ role: "user", parts: [{ text: JSON.stringify({ facts }) }] }],
      responseSchema: REPLY_SCHEMA,
      signal,
      onUsage,
    });
    const reply = content.parts.filter((part) => typeof part?.text === "string" && part.thought !== true)
      .map(({ text: piece }) => piece).join("").trim();
    if (!reply) throw new VertexGeminiError("VERTEX_EMPTY_RESPONSE", "The page summary returned no text.");
    return { text: reply };
  };
}
