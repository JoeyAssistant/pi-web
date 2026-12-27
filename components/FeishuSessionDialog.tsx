"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { useI18n } from "@/hooks/useI18n";
import {
  ConfigButton,
  ConfigDetailActions,
  ConfigDetailGrid,
  ConfigDetailGridRow,
  ConfigDetailHeader,
  ConfigDetailHeaderInfo,
  ConfigDetailStack,
  ConfigDetailTitle,
  ConfigField,
  ConfigFooter,
  ConfigFooterStatus,
  ConfigNotice,
  ConfigPanelShell,
  ConfigStatusDot,
} from "@/components/SettingsUi";
import { shortenPath } from "@/lib/display-path";
import { maskAppId, type FeishuApp } from "@/lib/feishu/app-types";

interface Binding { app: string | null; at: string }
interface Status {
  apps: Array<FeishuApp & { botName: string | null }>;
  directoryApp: string | null;
  binding: Binding | null;
  connected: string | null;
  statusText: string | null;
  cwd: string;
}
interface Result extends Omit<Status, "apps" | "cwd"> { ok: boolean; error?: string }

// The same control metrics as the settings panels (AgentsConfig, ModelsConfig): one look everywhere.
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

/** 「指挥官助手 · cli_a9f6…ceb」: the bot's name, and the App ID so two bots with one name are still told apart. */
function appLabel(app: FeishuApp, fallback: string): string {
  const who = app.botName || app.name || fallback;
  return app.appId ? `${who} · ${maskAppId(app.appId)}` : who;
}

/**
 * Feishu for one session: is *this* session connected, to which bot, and connect / disconnect.
 * The pi-feishu-handoff extension owns the connection and the binding; this only reads its state
 * and asks the session to run `/feishu`.
 */
export function FeishuSessionDialog({ sessionId, sessionName, onClose, onDone }: {
  sessionId: string;
  sessionName?: string;
  onClose: () => void;
  /** A one-line outcome for the sidebar toast, after a connect or disconnect. */
  onDone: (message: string) => void;
}) {
  const { t } = useI18n();
  const [status, setStatus] = useState<Status | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [app, setApp] = useState<string>("");
  const [busy, setBusy] = useState<"" | "connect" | "disconnect">("");
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/agent/${encodeURIComponent(sessionId)}/feishu`)
      .then(async (res) => {
        const body = (await res.json()) as Status & { error?: string };
        if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
        return body;
      })
      .then((body) => {
        if (cancelled) return;
        setStatus(body);
        setApp(body.binding?.app ?? body.directoryApp ?? "");
      })
      .catch((error) => { if (!cancelled) setLoadError(error instanceof Error ? error.message : String(error)); });
    return () => { cancelled = true; };
  }, [sessionId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && busy === "") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(null), 8000);
    return () => clearTimeout(timer);
  }, [result]);

  const apply = (body: Pick<Result, "binding" | "connected" | "statusText">) => {
    setStatus((prev) => (prev ? { ...prev, ...body, directoryApp: prev.directoryApp } : prev));
  };

  /** Re-read until the status is neither 连接中 nor absent-after-connect, or the budget runs out. */
  const pollUntilSettled = async (budgetMs: number) => {
    const until = Date.now() + budgetMs;
    while (Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 700));
      try {
        const res = await fetch(`/api/agent/${encodeURIComponent(sessionId)}/feishu`);
        if (!res.ok) return;
        const body = (await res.json()) as Status;
        apply(body);
        if (body.connected || !/连接中/.test(body.statusText ?? "")) return;
      } catch {
        return;
      }
    }
  };

  const run = async (action: "connect" | "disconnect") => {
    setBusy(action);
    setResult(null);
    try {
      const res = await fetch(`/api/agent/${encodeURIComponent(sessionId)}/feishu`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, app: action === "connect" ? app || null : undefined }),
      });
      const body = (await res.json().catch(() => ({}))) as Result;
      apply(body);
      setResult(body);
      if (body.ok) {
        const suffix = body.binding?.app ? t("feishu.connectedAppSuffix", { app: body.binding.app }) : "";
        onDone(action === "connect" ? t("feishu.connectedToast", { app: suffix }) : t("feishu.disconnectedToast"));
      }
      if (body.ok || /连接中/.test(body.statusText ?? "")) void pollUntilSettled(action === "connect" ? 6000 : 2000);
    } catch (error) {
      setResult({ ok: false, connected: null, statusText: status?.statusText ?? null, binding: status?.binding ?? null, directoryApp: status?.directoryApp ?? null, error: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy("");
    }
  };

  const connected = !!status?.connected;
  const selected = status?.apps.find((a) => a.name === app) ?? null;
  const footer = busy
    ? t("feishu.working")
    : connected
      ? t("feishu.footerConnected", { app: selected?.botName ?? selected?.name ?? t("feishu.defaultApp") })
      : status?.binding
        ? t("feishu.footerReconnects")
        : t("feishu.footerNotBound");

  return (
    <ConfigPanelShell
      embedded={false}
      title={t("feishu.title")}
      subtitle={sessionName}
      onClose={onClose}
      closeLabel={t("feishu.close")}
      width={540}
      height="auto"
    >
      <div className="config-detail">
        <ConfigDetailStack>
          {loadError && <ConfigNotice>{loadError}</ConfigNotice>}
          {!status && !loadError && <ConfigNotice>{t("feishu.loading")}</ConfigNotice>}
          {status && (
            <>
              <ConfigDetailHeader>
                <ConfigDetailHeaderInfo>
                  <ConfigStatusDot active={connected} />
                  <ConfigDetailTitle>
                    {connected ? t("feishu.stateConnected") : t("feishu.stateDisconnected")}
                  </ConfigDetailTitle>
                </ConfigDetailHeaderInfo>
                <ConfigDetailActions>
                  {connected ? (
                    <ConfigButton variant="danger" size="small" disabled={busy !== ""} onClick={() => run("disconnect")}>
                      {busy === "disconnect" ? t("feishu.working") : t("feishu.disconnect")}
                    </ConfigButton>
                  ) : (
                    <ConfigButton variant="primary" size="small" disabled={busy !== ""} onClick={() => run("connect")}>
                      {busy === "connect" ? t("feishu.working") : t("feishu.connect")}
                    </ConfigButton>
                  )}
                </ConfigDetailActions>
              </ConfigDetailHeader>

              {!connected && status.statusText && (
                <ConfigNotice>{status.statusText.replace(/^📱\s*/, "")}</ConfigNotice>
              )}
              {result && !result.ok && !status.statusText && (
                <ConfigNotice>{result.error ?? t("feishu.refused")}</ConfigNotice>
              )}

              <ConfigField label={t("feishu.app")}>
                <select
                  aria-label={t("feishu.app")}
                  style={connected ? { ...inputStyle, ...disabledInputStyle } : inputStyle}
                  value={app}
                  onChange={(event) => setApp(event.target.value)}
                  disabled={connected || busy !== ""}
                >
                  {status.apps.map((option) => (
                    <option key={option.name || "default"} value={option.name}>
                      {appLabel(option, t("feishu.defaultApp"))}
                    </option>
                  ))}
                </select>
              </ConfigField>

              <ConfigDetailGrid>
                <ConfigDetailGridRow label={t("feishu.directoryApp")}>
                  {status.directoryApp
                    ? appLabel(status.apps.find((a) => a.name === status.directoryApp) ?? { name: status.directoryApp, appId: null, botName: null }, t("feishu.defaultApp"))
                    : t("feishu.defaultApp")}
                </ConfigDetailGridRow>
                <ConfigDetailGridRow label={t("feishu.directory")} mono>
                  <span title={status.cwd}>{shortenPath(status.cwd)}</span>
                </ConfigDetailGridRow>
              </ConfigDetailGrid>
            </>
          )}
        </ConfigDetailStack>
      </div>
      {status && <ConfigFooter status={<ConfigFooterStatus summary={footer} tone={result && !result.ok ? "warning" : "default"} />} />}
    </ConfigPanelShell>
  );
}
