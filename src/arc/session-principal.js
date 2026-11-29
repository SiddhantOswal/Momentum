import { demoOwnsJob, demoOwnsLot, isDemoPrincipal } from "../hackathon-demo-auth.js";
import { accountOwnsJob, accountOwnsLot, isSessionPrincipal } from "../user-session-auth.js";

export const isArcPrincipal = (principal) => isDemoPrincipal(principal) || isSessionPrincipal(principal);
export const arcOwnsJob = (principal, id) => demoOwnsJob(principal, id) || accountOwnsJob(principal, id);
export const arcOwnsLot = (principal, id) => demoOwnsLot(principal, id) || accountOwnsLot(principal, id);
