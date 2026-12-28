"use client";

import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useI18n } from "@/hooks/useI18n";
import type { SessionInfo } from "@/lib/types";
import { readJsonOrThrow } from "@/lib/fetch-json";
import { errorMessage } from "@/lib/errors";
import { shortenPath } from "@/lib/display-path";
import { maskAppId } from "@/lib/feishu/app-types";
import type { FeishuOverviewApp, FeishuOverviewBinding } from "@/lib/feishu/overview-plan";
import { SecretTextInput } from "./SecretTextInput";
import {
  ConfigButton,
  ConfigDetail,
  ConfigDetailActions,
  ConfigDetailGrid,
  ConfigDetailGridRow,
  ConfigDetailHeader,
  ConfigDetailHeaderInfo,
  ConfigDetailStack,
  ConfigDetailTitle,
  ConfigEmptyState,
  ConfigField,
  ConfigFooter,
  ConfigFooterStatus,
  ConfigListAction,
  ConfigNotice,
  ConfigPanelShell,
  ConfigSidebar,
  ConfigSidebarGroupLabel,
  ConfigSidebarItem,
  ConfigSidebarList,
  ConfigSidebarText,
  ConfigSplitView,
  ConfigStatusDot,
} from "./SettingsUi";

interface Overview {
  apps: FeishuOverviewApp[];
  bindings: FeishuOverviewBinding[];
}
type Selection =
  | { kind: "app"; name: string }
  | { kind: "session"; sessionFile: string }
  | { kind: "add-app" }
  | { kind: "add-session"; picked?: string }
  | null;
interface Notice { text: string; tone: "default" | "warning" | "error" }

// The settings panels' control metrics (AgentsConfig): one look everywhere.
const inputStyle: CSSProperties = {
  width: "100%",
  minWidth: 0,
  height: 34,
  padding: "0 9px",
  border: "1px solid var(--border)",
  borderRadius: 5,
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 12,
  outline: "none",
};
const disabledInputStyle: CSSProperties = { background: "var(--bg-panel)", color: "var(--text-dim)", cursor: "default" };
const linkStyle: CSSProperties = { color: "var(--accent)", textDecoration: "none", fontSize: 12 };
const FEISHU_CONSOLE_URL = "https://open.feishu.cn/app";
/** How many sessions the picker lists; the rest are one search away. */
const PICKER_LIMIT = 30;

function postJson<T>(url: string, body: unknown, method = "POST"): Promise<T> {
  return fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((res) => readJsonOrThrow<T>(res));
}

/** Whether a session can be put on Feishu at all: a subagent's or a side chat's run is someone else's. */
function isBindable(session: SessionInfo): boolean {
  return session.relation?.kind !== "subagent" && session.relation?.kind !== "side";
}

/**
 * Settings › Feishu: the bots (their credentials) and which sessions are on Feishu. One place to
 * see who holds which bot — a bot serves one pi at a time. The pi-feishu-handoff extension owns
 * every connection and binding; this page reads its state and asks sessions to run `/feishu`.
 */
export function FeishuConfig({ embedded, onClose }: { embedded: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const [data, setData] = useState<Overview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selection>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState<string>("");
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
  const [query, setQuery] = useState("");
  const [appDraft, setAppDraft] = useState({ name: "", appId: "", appSecret: "" });
  const [botChoice, setBotChoice] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await fetch("/api/feishu").then((res) => readJsonOrThrow<Overview>(res)));
      setLoadError(null);
    } catch (error) {
      setLoadError(errorMessage(error));
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!notice || notice.tone === "default") return;
    const timer = setTimeout(() => setNotice(null), 8000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (selection?.kind !== "add-session") return;
    let cancelled = false;
    fetch("/api/sessions") // the sidebar's own list, cached: the summary one carries no session names
      .then((res) => readJsonOrThrow<{ sessions: SessionInfo[] }>(res))
      .then((body) => { if (!cancelled) setSessions(body.sessions); })
      .catch(() => { if (!cancelled) setSessions([]); });
    return () => { cancelled = true; };
  }, [selection?.kind]);

  const apps = useMemo(() => data?.apps ?? [], [data]);
  const bindings = useMemo(() => data?.bindings ?? [], [data]);
  const boundFiles = useMemo(() => new Set(bindings.map((b) => b.sessionFile)), [bindings]);
  const appLabel = useCallback(
    (name: string) => apps.find((a) => a.name === name)?.botName || name || t("feishu.defaultApp"),
    [apps, t],
  );

  const selectedApp = selection?.kind === "app" ? apps.find((a) => a.name === selection.name) ?? null : null;
  const selectedBinding = selection?.kind === "session" ? bindings.find((b) => b.sessionFile === selection.sessionFile) ?? null : null;

  /** After a write the route answers with the whole picture again: take it, keep the selection meaningful. */
  const apply = (next: Overview, text?: string) => {
    setData(next);
    if (text) setNotice({ text, tone: "default" });
  };

  const run = async (key: string, work: () => Promise<void>) => {
    setBusy(key);
    setNotice(null);
    try {
      await work();
    } catch (error) {
      setNotice({ text: errorMessage(error), tone: "error" });
    } finally {
      setBusy("");
    }
  };

  const addApp = () => run("add-app", async () => {
    const next = await postJson<Overview>("/api/feishu/apps", appDraft);
    apply(next, t("feishu.appAdded", { name: appDraft.name.trim() }));
    setAppDraft({ name: "", appId: "", appSecret: "" });
    setSelection({ kind: "app", name: next.apps.find((a) => a.name === appDraft.name.trim())?.name ?? "" });
  });

  const deleteApp = (name: string) => run("delete-app", async () => {
    if (!window.confirm(t("feishu.deleteAppConfirm", { name: appLabel(name) }))) return;
    apply(await postJson<Overview>(`/api/feishu/apps?name=${encodeURIComponent(name)}`, {}, "DELETE"));
    setSelection(null);
  });

  const bind = (sessionId: string, app: string) => run("bind", async () => {
    const next = await postJson<Overview & { ok: boolean; error?: string }>("/api/feishu/bindings", { sessionId, app: app || null });
    apply(next);
    if (!next.ok) {
      setNotice({ text: next.error ?? t("feishu.refused"), tone: "warning" });
      return;
    }
    const bound = next.bindings.find((b) => b.sessionId === sessionId);
    setSelection(bound ? { kind: "session", sessionFile: bound.sessionFile } : null);
  });

  const unbind = (binding: FeishuOverviewBinding) => run("unbind", async () => {
    const next = await postJson<Overview & { ok: boolean; error?: string }>("/api/feishu/bindings", { sessionId: binding.sessionId }, "DELETE");
    apply(next);
    setSelection(null);
    if (!next.ok) setNotice({ text: next.error ?? t("feishu.refused"), tone: "warning" });
  });

  const candidates = useMemo(() => {
    if (!sessions) return null;
    const q = query.trim().toLowerCase();
    return sessions
      .filter((s) => isBindable(s) && !boundFiles.has(s.path))
      .filter((s) => !q || (s.name || s.firstMessage || s.id).toLowerCase().includes(q) || s.cwd.toLowerCase().includes(q))
      .sort((a, b) => (a.modified < b.modified ? 1 : a.modified > b.modified ? -1 : 0))
      .slice(0, PICKER_LIMIT);
  }, [sessions, query, boundFiles]);

  const picked = selection?.kind === "add-session" && selection.picked ? sessions?.find((s) => s.id === selection.picked) ?? null : null;
  const bindingBot = botChoice || selectedBinding?.app || "";
  const canSwitch = !!selectedBinding && selectedBinding.connected && bindingBot !== (selectedBinding.app ?? "");

  // ── the left list ────────────────────────────────────────────────────────
  const sidebar = (
    <ConfigSidebar>
      <ConfigSidebarList>
        <div className="config-sidebar-group">
          <ConfigSidebarGroupLabel>{t("feishu.appsGroup")}</ConfigSidebarGroupLabel>
          {apps.length === 0 && !loadError && <ConfigSidebarText className="is-muted">{t("feishu.emptyApps")}</ConfigSidebarText>}
          {apps.map((app) => (
            <ConfigSidebarItem
              key={app.name || "default"}
              active={selection?.kind === "app" && selection.name === app.name}
              onClick={() => { setSelection({ kind: "app", name: app.name }); setBotChoice(""); }}
            >
              <ConfigStatusDot active={app.inUseBy !== null} />
              <ConfigSidebarText className="is-grow">{appLabel(app.name)}</ConfigSidebarText>
              {app.inUseBy && <ConfigSidebarText className="config-sidebar-tag" title={app.inUseBy.sessionName}>{app.inUseBy.sessionName}</ConfigSidebarText>}
            </ConfigSidebarItem>
          ))}
        </div>
        <div className="config-sidebar-group">
          <ConfigSidebarGroupLabel>{t("feishu.sessionsGroup")}</ConfigSidebarGroupLabel>
          {bindings.length === 0 && !loadError && <ConfigSidebarText className="is-muted">{t("feishu.emptySessions")}</ConfigSidebarText>}
          {bindings.map((binding) => (
            <ConfigSidebarItem
              key={binding.sessionFile}
              active={selection?.kind === "session" && selection.sessionFile === binding.sessionFile}
              onClick={() => { setSelection({ kind: "session", sessionFile: binding.sessionFile }); setBotChoice(""); }}
            >
              <ConfigStatusDot active={binding.connected} />
              <ConfigSidebarText className={`is-grow${binding.exists ? "" : " is-muted"}`}>{binding.sessionName || binding.sessionId.slice(0, 12)}</ConfigSidebarText>
              <ConfigSidebarText className="config-sidebar-tag">{appLabel(binding.app ?? "")}</ConfigSidebarText>
            </ConfigSidebarItem>
          ))}
        </div>
      </ConfigSidebarList>
      <ConfigListAction active={selection?.kind === "add-app"} onClick={() => setSelection({ kind: "add-app" })}>{t("feishu.addApp")}</ConfigListAction>
      <ConfigListAction active={selection?.kind === "add-session"} onClick={() => { setSelection({ kind: "add-session" }); setQuery(""); setBotChoice(""); }}>{t("feishu.addSession")}</ConfigListAction>
    </ConfigSidebar>
  );

  // ── the right pane ───────────────────────────────────────────────────────
  let detail: ReactNode = <ConfigEmptyState>{t("feishu.emptyDetail")}</ConfigEmptyState>;
  let footerStatus: ReactNode = null;
  let footerActions: ReactNode = null;

  if (loadError) {
    detail = <ConfigNotice>{loadError}</ConfigNotice>;
  } else if (!data) {
    detail = <ConfigNotice>{t("feishu.loading")}</ConfigNotice>;
  } else if (selection?.kind === "add-app") {
    const canSave = appDraft.name.trim() && appDraft.appId.trim() && appDraft.appSecret.trim() && busy === "";
    detail = (
      <ConfigDetailStack>
        <ConfigDetailHeader>
          <ConfigDetailHeaderInfo><ConfigDetailTitle>{t("feishu.addApp")}</ConfigDetailTitle></ConfigDetailHeaderInfo>
          <ConfigDetailActions><a href={FEISHU_CONSOLE_URL} target="_blank" rel="noreferrer" style={linkStyle}>{t("feishu.createAtFeishu")} ↗</a></ConfigDetailActions>
        </ConfigDetailHeader>
        <ConfigField label={t("feishu.appName")}>
          <input aria-label={t("feishu.appName")} style={inputStyle} value={appDraft.name} placeholder={t("feishu.appNamePlaceholder")}
            spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off"
            onChange={(e) => setAppDraft((d) => ({ ...d, name: e.target.value }))} />
        </ConfigField>
        <ConfigField label={t("feishu.appId")}>
          <input aria-label={t("feishu.appId")} style={{ ...inputStyle, fontFamily: "var(--font-mono)" }} value={appDraft.appId} placeholder={t("feishu.appIdPlaceholder")}
            spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off"
            onChange={(e) => setAppDraft((d) => ({ ...d, appId: e.target.value.trim() }))} />
        </ConfigField>
        <ConfigField label={t("feishu.appSecret")}>
          <SecretTextInput ariaLabel={t("feishu.appSecret")} value={appDraft.appSecret} onChange={(v) => setAppDraft((d) => ({ ...d, appSecret: v }))} placeholder={t("feishu.appSecretPlaceholder")} mono />
        </ConfigField>
      </ConfigDetailStack>
    );
    footerActions = <ConfigButton variant="primary" disabled={!canSave} onClick={() => void addApp()}>{t("feishu.save")}</ConfigButton>;
  } else if (selection?.kind === "add-session") {
    if (picked) {
      const canBind = busy === "";
      detail = (
        <ConfigDetailStack>
          <ConfigDetailHeader>
            <ConfigDetailHeaderInfo><ConfigDetailTitle>{picked.name || picked.firstMessage || picked.id.slice(0, 12)}</ConfigDetailTitle></ConfigDetailHeaderInfo>
          </ConfigDetailHeader>
          <ConfigDetailGrid>
            <ConfigDetailGridRow label={t("feishu.app")}>{appLabel(bindingBot)}</ConfigDetailGridRow>
            <ConfigDetailGridRow label={t("feishu.directory")} mono>{shortenPath(picked.cwd)}</ConfigDetailGridRow>
          </ConfigDetailGrid>
          <ConfigField label={t("feishu.app")}>
            <select aria-label={t("feishu.app")} style={inputStyle} value={bindingBot} disabled={!canBind} onChange={(e) => setBotChoice(e.target.value)}>
              {apps.map((app) => <option key={app.name || "default"} value={app.name}>{appLabel(app.name)}</option>)}
            </select>
          </ConfigField>
        </ConfigDetailStack>
      );
      footerActions = <ConfigButton variant="primary" disabled={!canBind} onClick={() => void bind(picked.id, bindingBot)}>{t("feishu.connect")}</ConfigButton>;
    } else {
      detail = (
        <ConfigDetailStack>
          <ConfigDetailHeader>
            <ConfigDetailHeaderInfo><ConfigDetailTitle>{t("feishu.pickSession")}</ConfigDetailTitle></ConfigDetailHeaderInfo>
          </ConfigDetailHeader>
          <input aria-label={t("feishu.searchSessions")} style={inputStyle} value={query} placeholder={t("feishu.searchSessions")} autoFocus
            onChange={(e) => setQuery(e.target.value)} />
          <div className="feishu-session-picker" role="listbox" aria-label={t("feishu.pickSession")}>
            {candidates === null && <ConfigNotice>{t("feishu.loading")}</ConfigNotice>}
            {candidates !== null && candidates.length === 0 && <ConfigSidebarText className="is-muted">{t("feishu.noSessions")}</ConfigSidebarText>}
            {candidates?.map((s) => (
              <ConfigSidebarItem key={s.id} onClick={() => setSelection({ kind: "add-session", picked: s.id })}>
                <ConfigSidebarText className="is-grow" title={s.cwd}>{s.name || s.firstMessage || s.id.slice(0, 12)}</ConfigSidebarText>
                <ConfigSidebarText className="config-sidebar-tag">{shortenPath(s.cwd)}</ConfigSidebarText>
              </ConfigSidebarItem>
            ))}
          </div>
        </ConfigDetailStack>
      );
    }
  } else if (selectedApp) {
    const deletable = selectedApp.name !== "" && !selectedApp.inUseBy;
    detail = (
      <ConfigDetailStack>
        <ConfigDetailHeader>
          <ConfigDetailHeaderInfo><ConfigStatusDot active={selectedApp.inUseBy !== null} /><ConfigDetailTitle>{appLabel(selectedApp.name)}</ConfigDetailTitle></ConfigDetailHeaderInfo>
          {selectedApp.name !== "" && (
            <ConfigDetailActions>
              <ConfigButton variant="danger" size="small" disabled={!deletable || busy !== ""} title={selectedApp.inUseBy ? t("feishu.inUseBySession", { name: selectedApp.inUseBy.sessionName }) : undefined} onClick={() => void deleteApp(selectedApp.name)}>
                {t("feishu.deleteApp")}
              </ConfigButton>
            </ConfigDetailActions>
          )}
        </ConfigDetailHeader>
        <ConfigDetailGrid>
          <ConfigDetailGridRow label={t("feishu.appId")} mono>{selectedApp.appId ? maskAppId(selectedApp.appId) : "—"}</ConfigDetailGridRow>
          <ConfigDetailGridRow label={t("feishu.status")}>
            {selectedApp.inUseBy
              ? t("feishu.inUseBySession", { name: selectedApp.inUseBy.sessionName || selectedApp.inUseBy.sessionId.slice(0, 12) })
              : t("feishu.idle")}
          </ConfigDetailGridRow>
          {selectedApp.inUseBy && selectedApp.inUseBy.cwd && (
            <ConfigDetailGridRow label={t("feishu.directory")} mono>{shortenPath(selectedApp.inUseBy.cwd)}</ConfigDetailGridRow>
          )}
        </ConfigDetailGrid>
      </ConfigDetailStack>
    );
  } else if (selectedBinding) {
    const statusText = selectedBinding.connected
      ? t("feishu.connected")
      : selectedBinding.statusText?.replace(/^📱\s*/, "")
        ?? (!selectedBinding.exists ? t("feishu.sessionMissing") : t("feishu.footerReconnects"));
    detail = (
      <ConfigDetailStack>
        <ConfigDetailHeader>
          <ConfigDetailHeaderInfo><ConfigStatusDot active={selectedBinding.connected} /><ConfigDetailTitle>{selectedBinding.sessionName || selectedBinding.sessionId.slice(0, 12)}</ConfigDetailTitle></ConfigDetailHeaderInfo>
          {(selectedBinding.connected || selectedBinding.exists) && (
            <ConfigDetailActions>
              <ConfigButton variant="danger" size="small" disabled={busy !== ""} onClick={() => void unbind(selectedBinding)}>{t("feishu.disconnect")}</ConfigButton>
            </ConfigDetailActions>
          )}
        </ConfigDetailHeader>
        {!selectedBinding.exists && <ConfigNotice>{t("feishu.sessionMissing")}</ConfigNotice>}
        <ConfigDetailGrid>
          <ConfigDetailGridRow label={t("feishu.status")} tone={selectedBinding.connected ? "plain" : "muted"}>{statusText}</ConfigDetailGridRow>
          {selectedBinding.cwd && <ConfigDetailGridRow label={t("feishu.directory")} mono>{shortenPath(selectedBinding.cwd)}</ConfigDetailGridRow>}
        </ConfigDetailGrid>
        <ConfigField label={t("feishu.app")}>
          <select aria-label={t("feishu.app")} style={selectedBinding.connected ? { ...inputStyle, ...disabledInputStyle } : inputStyle} value={bindingBot}
            disabled={(selectedBinding.connected && !canSwitch) || busy !== ""}
            onChange={(e) => setBotChoice(e.target.value)}>
            {apps.map((app) => <option key={app.name || "default"} value={app.name}>{appLabel(app.name)}</option>)}
          </select>
        </ConfigField>
      </ConfigDetailStack>
    );
    footerStatus = selectedBinding.connected ? t("feishu.footerConnected") : selectedBinding.exists ? t("feishu.footerReconnects") : null;
    footerActions = (canSwitch || (!selectedBinding.connected && selectedBinding.exists)) ? (
      <ConfigButton variant="primary" disabled={busy !== ""} onClick={() => void bind(selectedBinding.sessionId, bindingBot)}>{t("feishu.connect")}</ConfigButton>
    ) : null;
  }

  return (
    <ConfigPanelShell embedded={embedded} title={t("common.feishu")} closeLabel={t("feishu.close")} onClose={onClose}>
      <ConfigSplitView>
        {sidebar}
        <ConfigDetail>
          <ConfigDetailStack className="is-fill">{detail}</ConfigDetailStack>
        </ConfigDetail>
      </ConfigSplitView>
      <ConfigFooter status={<ConfigFooterStatus summary={busy ? t("feishu.working") : notice?.text ?? footerStatus ?? ""} tone={notice?.tone === "error" ? "error" : notice?.tone === "warning" ? "warning" : "default"} />}>
        {footerActions}
      </ConfigFooter>
    </ConfigPanelShell>
  );
}
