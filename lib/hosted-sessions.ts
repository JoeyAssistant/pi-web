import { existsSync } from "fs";
import { startRpcSession } from "@/lib/rpc-manager";
import { readSessionHeader } from "@/lib/session-reader";

/**
 * The sessions an extension has a claim on — put on Feishu, registered as a mesh node — went
 * offline with the last server process. After a start, open each: its runtime comes up and the
 * extension does its own thing on `session_start` (reconnects, comes up as its node). A restart
 * costs a few seconds of downtime, not the binding. A session whose file is gone is skipped and
 * left for the extension to forget; one failure never stops the others.
 */
export type SessionClaimSource = { what: string; files: string[] };

/** Open the claimed sessions once, de-duplicated. Returns what happened, for the log. */
export async function restoreHostedSessions(sources: SessionClaimSource[]): Promise<void> {
  const files = new Map<string, string[]>();
  for (const { what, files: list } of sources) {
    for (const file of list) files.set(file, [...(files.get(file) ?? []), what]);
  }
  if (files.size === 0) return;
  let opened = 0;
  let missing = 0;
  let failed = 0;
  for (const [sessionFile, claims] of files) {
    if (!existsSync(sessionFile)) {
      missing++;
      continue;
    }
    const header = readSessionHeader(sessionFile);
    if (!header) {
      missing++;
      continue;
    }
    try {
      await startRpcSession(header.id, sessionFile, header.cwd, {});
      opened++;
    } catch (error) {
      failed++;
      console.error(`[pi-web] ${claims.join("+")}: could not reopen session ${header.id}: ${error instanceof Error ? error.message : error}`);
    }
  }
  console.log(`[pi-web] hosted sessions: reopened ${opened} of ${files.size} (missing ${missing}, failed ${failed})`);
}
