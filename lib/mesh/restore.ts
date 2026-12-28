import { readMeshRegistrations } from "./registrations";

/** The sessions registered as mesh nodes are reopened by `restoreHostedSessions` (see instrumentation-node.ts). */
export function meshClaimedSessionFiles(): string[] {
  return Object.keys(readMeshRegistrations());
}
