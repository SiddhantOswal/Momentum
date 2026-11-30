import modelConfig from "../../config/gcp-vertex-ai.json" with { type: "json" };

/** The model every Gemini request of this deployment uses; it overrides the model of each role. */
export const servedGeminiModel = (env) => env.GEMINI_MODEL ?? modelConfig.testModel;
