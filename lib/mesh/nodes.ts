import { existsSync, readFileSync } from "fs";
import { join } from "path";

/**
 * The extension's node records, read-only: `<home>/nodes/<name>.json` says which process is that
 * node right now (the extension writes it on start, removes it on stop, and garbage-collects the
 * records of dead processes). A record whose process is gone is not a node.
 */

export interface MeshNodeRecord {
  name: string;
  pid: number;
  startedAt: string;
  cwd: string;
  model?: string;
}

function processAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The live record of a node, or null: no record, unreadable, or a dead process. */
export function readMeshNode(name: string, home: string, alive: (pid: number) => boolean = processAlive): MeshNodeRecord | null {
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(name)) return null;
  const file = join(home, "nodes", `${name}.json`);
  if (!existsSync(file)) return null;
  try {
    const record = JSON.parse(readFileSync(file, "utf8")) as Partial<MeshNodeRecord>;
    if (typeof record.pid !== "number" || !alive(record.pid)) return null;
    return {
      name: typeof record.name === "string" ? record.name : name,
      pid: record.pid,
      startedAt: typeof record.startedAt === "string" ? record.startedAt : "",
      cwd: typeof record.cwd === "string" ? record.cwd : "",
      ...(typeof record.model === "string" ? { model: record.model } : {}),
    };
  } catch {
    return null;
  }
}
