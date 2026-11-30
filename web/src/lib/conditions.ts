export type SourcedField = "ambientRhPct" | "ambientTempC" | "paperMoisturePct";
/** One entry of a stored job's conditionProvenance (ADR-0013). */
export type ConditionSourceEntry = { field: string; label: string; provenance: string; observedAt?: string };
export type RecordedConditions = { conditionSource?: string; conditionProvenance?: ConditionSourceEntry[] };

/** The stored source of one value, worded to sit inside a sentence. */
export function sourceWords(conditions: RecordedConditions, field: SourcedField): string {
  const label = conditions.conditionProvenance?.find((entry) => entry.field === field)?.label;
  if (label) return label.charAt(0).toLowerCase() + label.slice(1);
  return conditions.conditionSource === "simulated-sensor" ? "from a stored simulated reading" : "source not recorded";
}

/** Whether a stored explanation contains the server's sentence about who wrote it (src/job-coordinator.js). */
export const namesExplanationAuthor = (text: string) => /Gemini (wrote the explanation that follows|did not write this explanation)/.test(text);
