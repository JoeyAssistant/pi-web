import { restoreHostedSessions } from "@/lib/hosted-sessions";
import { readFeishuBindings } from "./bindings";

/** The sessions bound to Feishu are reopened by `restoreHostedSessions` (see instrumentation-node.ts). */
export function feishuClaimedSessionFiles(): string[] {
  return Object.keys(readFeishuBindings());
}
