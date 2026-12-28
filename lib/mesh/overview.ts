import { listAllSessions } from "@/lib/session-reader";
import { getRpcSession } from "@/lib/rpc-manager";
import { meshHome, readMeshRegistrations, type MeshRegistration } from "./registrations";
import { readMeshNode } from "./nodes";

export interface MeshNodeView extends MeshRegistration {
  sessionId: string;
  sessionFile: string;
  cwd: string;
  /** The name a person sees, or "" when the session file is gone. */
  sessionName: string;
  exists: boolean;
  /** A live process is that node right now. */
  online: boolean;
  /** Why the last start was refused, as the extension put it in the status bar. */
  statusText: string | null;
}

/** Everything Settings › Mesh shows, read from what the extension keeps (never written here). */
export async function meshOverview(): Promise<{ nodes: MeshNodeView[] }> {
  const [registrations, sessions] = await Promise.all([
    readMeshRegistrations(),
    // The full list (cached, as the sidebar's): the summary one skips session names.
    listAllSessions({ allowStale: true }).catch(() => []),
  ]);
  const byFile = new Map(sessions.map((s) => [s.path, s]));
  const home = meshHome();
  const nodes = Object.entries(registrations).map(([sessionFile, registration]) => {
    const info = byFile.get(sessionFile);
    const sessionId = info?.id ?? "";
    return {
      ...registration,
      sessionId,
      sessionFile,
      cwd: info?.cwd ?? "",
      sessionName: info ? info.name || info.firstMessage || info.id.slice(0, 12) : "",
      exists: Boolean(info),
      online: readMeshNode(registration.name, home) !== null,
      statusText: sessionId && getRpcSession(sessionId)?.isAlive() ? getRpcSession(sessionId)?.getExtensionStatus("pi-mesh") ?? null : null,
    };
  });
  // Oldest registration first: the order a person built the mesh in.
  nodes.sort((a, b) => (a.at > b.at ? 1 : a.at < b.at ? -1 : 0));
  return { nodes };
}
