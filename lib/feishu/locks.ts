import { existsSync, readFileSync } from "fs";
import { join } from "path";

/**
 * The extension's gateway locks, read-only: `<STATE_DIR>/gateway-<appId>.json` says which pi
 * holds a bot right now (one bot, one pi). A record whose process is gone or whose heartbeat
 * stopped is not a holder — the extension would take the bot over, and so must this read.
 */

/** The extension's lock goes stale after this long without a heartbeat. */
export const FEISHU_LOCK_STALE_MS = 20_000;

export interface FeishuHolder {
  appId: string;
  pid: number;
  role: string;
  cwd: string;
  sessionFile: string | null;
  sessionName: string | null;
  startedAt: string;
  heartbeatAt: string;
  connection: "starting" | "connected" | "reconnecting" | "disconnected";
}

function processAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: the process exists but belongs to another user.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The live holder of a bot, or null: no record, unreadable, stale, or a dead process. */
export function readFeishuLock(appId: string, stateDir: string, now = Date.now()): FeishuHolder | null {
  const file = join(stateDir, `gateway-${appId}.json`);
  if (!existsSync(file)) return null;
  let record: Partial<FeishuHolder>;
  try {
    record = JSON.parse(readFileSync(file, "utf8")) as Partial<FeishuHolder>;
  } catch {
    return null;
  }
  if (typeof record.pid !== "number" || typeof record.heartbeatAt !== "string") return null;
  const beat = Date.parse(record.heartbeatAt);
  if (!Number.isFinite(beat) || now - beat > FEISHU_LOCK_STALE_MS || !processAlive(record.pid)) return null;
  return {
    appId: typeof record.appId === "string" ? record.appId : appId,
    pid: record.pid,
    role: typeof record.role === "string" ? record.role : "unknown",
    cwd: typeof record.cwd === "string" ? record.cwd : "",
    sessionFile: typeof record.sessionFile === "string" ? record.sessionFile : null,
    sessionName: typeof record.sessionName === "string" ? record.sessionName : null,
    startedAt: typeof record.startedAt === "string" ? record.startedAt : "",
    heartbeatAt: record.heartbeatAt,
    connection: record.connection ?? "starting",
  };
}
