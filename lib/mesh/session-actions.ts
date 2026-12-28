import { getRpcSession, startRpcSession } from "@/lib/rpc-manager";
import { sessionWhere } from "@/lib/feishu/session-actions";
import { meshHome, readMeshRegistrations, type MeshRegistration } from "./registrations";
import { readMeshNode } from "./nodes";

/**
 * Ask a session's pi-mesh extension to make it a node, or to take it down. The extension owns the
 * registration (`registrations.json`); this runs its `/mesh` command in that session. A session
 * that is not running is opened first — the same thing a restart does for every registered one.
 */

export interface MeshActionResult {
  ok: boolean;
  /** The session's registration after the command, or null. */
  registration: MeshRegistration | null;
  /** Why it did not work, when it did not. */
  error?: string;
}

class MeshActionError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "MeshActionError";
    this.status = status;
  }
}

async function runMeshCommand(id: string, command: string): Promise<string> {
  const where = await sessionWhere(id);
  if (!where) throw new MeshActionError("会话不存在", 404);
  let session = getRpcSession(id);
  if (!session?.isAlive()) {
    if (!where.sessionFile) throw new MeshActionError("会话尚未保存，发一条消息后再试", 409);
    ({ session } = await startRpcSession(id, where.sessionFile, where.cwd, {}));
  }
  await session.send({ type: "prompt", message: command, expandPromptTemplates: true });
  return session.sessionFile || where.sessionFile || "";
}

function registrationOf(sessionFile: string): MeshRegistration | null {
  return readMeshRegistrations()[sessionFile.trim() ? sessionFile.trim() : ""] ?? null;
}

/** What the extension left in the status bar (it reports there why a start was refused). */
function statusOf(id: string): string | null {
  return getRpcSession(id)?.getExtensionStatus("pi-mesh") ?? null;
}

/** `/mesh start <name>`: the session comes up as that node and is remembered as it. */
export async function startMeshNode(id: string, name: string): Promise<MeshActionResult> {
  const sessionFile = await runMeshCommand(id, `/mesh start ${name}`);
  await new Promise((resolve) => setTimeout(resolve, 300)); // the record is written just before the command returns
  const registration = registrationOf(sessionFile);
  const online = registration?.name === name && readMeshNode(name, meshHome()) !== null;
  if (registration && online) return { ok: true, registration };
  const text = statusOf(id)?.replace(/^[⚠️🔌🔁]\s*pi-mesh[：:]?\s*/, "");
  return { ok: false, registration, error: text ?? "未上线" };
}

/** `/mesh stop`: the session goes down and is forgotten as a node. */
export async function stopMeshNode(id: string): Promise<MeshActionResult> {
  const sessionFile = await runMeshCommand(id, "/mesh stop");
  await new Promise((resolve) => setTimeout(resolve, 300));
  const registration = registrationOf(sessionFile);
  return registration ? { ok: false, registration, error: statusOf(id) ?? "未能取消注册" } : { ok: true, registration: null };
}
