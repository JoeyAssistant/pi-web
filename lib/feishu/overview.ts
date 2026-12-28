import { listAllSessions } from "@/lib/session-reader";
import { listFeishuApps, feishuHandoffHome } from "./apps";
import { withBotNames } from "./app-names";
import { readFeishuBindings } from "./bindings";
import { readFeishuLock } from "./locks";
import { holderOfSession } from "./session-actions";
import { planFeishuOverview, type OverviewSession } from "./overview-plan";

/** Everything Settings › Feishu shows, read from what the extension keeps (never written here). */
export async function feishuOverview() {
  const [apps, bindingMap, sessions] = await Promise.all([
    withBotNames(listFeishuApps()),
    readFeishuBindings(),
    // The full list (cached, as the sidebar's): the summary one skips session names.
    listAllSessions({ allowStale: true }).catch(() => []),
  ]);
  const byFile = new Map(sessions.map((s) => [s.path, s]));
  const home = feishuHandoffHome();
  const holders = Object.fromEntries(apps.map((app) => [app.appId ?? "", app.appId ? readFeishuLock(app.appId, home) : null]));
  return planFeishuOverview({
    apps,
    holders,
    bindings: bindingMap,
    lookup(sessionFile): OverviewSession | null {
      const info = byFile.get(sessionFile);
      if (info) {
        return { sessionId: info.id, sessionFile, cwd: info.cwd, sessionName: info.name || info.firstMessage || info.id.slice(0, 12), exists: true };
      }
      return null;
    },
    stateOf(_sessionId, sessionFile) {
      // From the lock, not the status bar: the bar's text changes while a task runs.
      return { connected: holderOfSession(sessionFile)?.connection === "connected", statusText: null };
    },
  });
}
