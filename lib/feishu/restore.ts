import { existsSync } from "fs";
import { startRpcSession } from "@/lib/rpc-manager";
import { readSessionHeader } from "@/lib/session-reader";
import { planFeishuRestore, readFeishuBindings } from "./bindings";

/**
 * After a server start, open every session that is bound to Feishu. Opening one creates its
 * runtime, and the extension reconnects it on `session_start` — so a restart costs a few seconds
 * of downtime, not the binding. A session whose file is gone is skipped (and left in the file:
 * forgetting it is the extension's job). Errors are logged and never stop the others.
 */
export async function restoreFeishuSessions(): Promise<{ opened: string[]; missing: number; failed: number }> {
  const { toOpen, missing } = planFeishuRestore(readFeishuBindings(), { exists: existsSync, header: readSessionHeader });
  const result = { opened: [] as string[], missing: missing.length, failed: 0 };
  for (const { id, sessionFile, cwd } of toOpen) {
    try {
      await startRpcSession(id, sessionFile, cwd, {});
      result.opened.push(id);
    } catch (error) {
      result.failed++;
      console.error(`[pi-web] feishu: could not reopen bound session ${id}: ${error instanceof Error ? error.message : error}`);
    }
  }
  if (toOpen.length) console.log(`[pi-web] feishu: reopened ${result.opened.length} of ${toOpen.length} bound session(s)`);
  return result;
}
