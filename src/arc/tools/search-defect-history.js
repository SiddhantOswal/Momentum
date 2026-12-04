import { findSeenBefore } from "../../commands/history.js";
import { SeenBeforeRequestSchema } from "../../schemas.js";

export const searchDefectHistoryTool = {
  name: "search_defect_history",
  description: "Find lots in the lot history where a defect was the main problem at similar humidity.",
  schema: () => SeenBeforeRequestSchema,
  execute: (args, { deps }) => findSeenBefore(args, deps),
};
