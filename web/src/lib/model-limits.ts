import type { Defect } from "./api";

type Use = Partial<Record<Defect, { useClass: string }>>;
const NAMES: Record<Defect, string> = { WARP: "Warp", DELAM: "Delamination", STRENGTH: "Strength", PRINT: "Print", CRACK: "Crack" };

/** What the stored job records about how far each model can be trusted. */
export function modelLimits(job: { recommended: { risk: { targetUse?: Use } }; baseline: { risk: { targetUse?: Use } } }): string {
  const targetUse = job.recommended.risk.targetUse ?? job.baseline.risk.targetUse;
  if (!targetUse) return "This job does not record how far each model can be trusted.";
  const uses = Object.entries(targetUse) as [Defect, { useClass: string }][];
  const named = (useClass: string) => uses.filter(([, use]) => use.useClass === useClass).map(([defect]) => NAMES[defect]);
  const lines = [
    ...named("advisory").map((name) => `${name} is low confidence and does not choose settings.`),
    ...named("abstain").map((name) => `${name} has no estimate.`),
  ];
  return lines.length ? lines.join(" ") : "All five estimates are used to choose settings.";
}
