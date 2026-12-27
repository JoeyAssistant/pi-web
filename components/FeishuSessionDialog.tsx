"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { ConfigButton, ConfigEmptyState, ConfigNotice, ConfigPanelShell, ConfigStatusDot } from "@/components/SettingsUi";
import { maskAppId, type FeishuApp } from "@/lib/feishu/app-types";

/** 「指挥官助手 · cli_a9f6…ceb」; the App ID stays so two bots with one name are still told apart. */
export function feishuAppLabel(app: FeishuApp & { botName?: string | null }, fallback: string): string {
  const who = app.botName || app.name || fallback;
  return app.appId ? `${who} · ${maskAppId(app.appId)}` : who;
}

interface Binding { app: string | null; autoStart: boolean; configured: boolean }
interface Status { apps: Array<FeishuApp & { botName: string | null }>; binding: Binding; connected: string | null; statusText: string | null; cwd: string; error?: string }
interface Result { ok: boolean; connected: string | null; statusText: string | null; binding: Binding; error?: string }

/**
 * 「飞书」for one session: is this session connected to a Feishu bot, which app it is bound to,
 * and connect / disconnect. The pi-feishu-handoff extension does the work; this only edits the
 * binding and asks the session to run `/feishu`.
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
      .then((body) => { if (!cancelled) { setStatus(body); setApp(body.binding.app ?? ""); } })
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
    const timer = setTimeout(() => setResult(null), 6000);
    return () => clearTimeout(timer);
  }, [result]);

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
      setStatus((prev) => (prev && body.binding ? { ...prev, binding: body.binding, connected: body.connected, statusText: body.statusText } : prev));
      setResult(body);
      // The connection can settle a moment after the command returns (WebSocket handshake):
      // look again for a few seconds so the dialog ends on the true state, not on 连接中….
      if (body.ok || /连接中/.test(body.statusText ?? "")) void pollUntilSettled(action === "connect" ? 6000 : 2000);
      if (body.ok) {
        onDone(action === "connect"
          ? t("feishu.connectedToast", { app: body.binding.app ?? "" })
          : t("feishu.disconnectedToast"));
      }
    } catch (error) {
      setResult({ ok: false, connected: null, statusText: status?.statusText ?? null, binding: status?.binding ?? { app: null, autoStart: false, configured: false }, error: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy("");
    }
  };

  /** Re-read the status until it is neither 连接中 nor absent-after-connect, or the budget runs out. */
  const pollUntilSettled = async (budgetMs: number) => {
    const until = Date.now() + budgetMs;
    while (Date.now() < until) {
      await new Promise((r) => setTimeout(r, 700));
      try {
        const res = await fetch(`/api/agent/${encodeURIComponent(sessionId)}/feishu`);
        if (!res.ok) return;
        const body = (await res.json()) as Status;
        setStatus((prev) => (prev ? { ...prev, connected: body.connected, statusText: body.statusText } : body));
        if (body.connected || !/连接中/.test(body.statusText ?? "")) return;
      } catch {
        return;
      }
    }
  };

  const connected = !!status?.connected;
  // Options carry the bot's App ID so "default app" is not a guess: it is the one with this `cli_…`.
  const options = status?.apps ?? [];

  return (
    <ConfigPanelShell
      embedded={false}
      title={t("feishu.title")}
      subtitle={sessionName}
      onClose={onClose}
      closeLabel={t("feishu.close")}
      width={520}
      height="auto"
    >
      <div className="config-detail" style={{ padding: "16px 20px 20px" }}>
        {loadError && <ConfigNotice><ConfigEmptyState>{loadError}</ConfigEmptyState></ConfigNotice>}
        {!status && !loadError && <ConfigEmptyState>{t("feishu.loading")}</ConfigEmptyState>}
        {status && (
          <>
            <div className="config-footer" style={{ borderBottom: "1px solid var(--border)", paddingBottom: 12 }}>
              <div className="config-footer-status" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <ConfigStatusDot active={connected} />
                <span>{connected ? t("feishu.stateConnected") : t("feishu.stateDisconnected")}</span>
                {status.connected && <span style={{ color: "var(--text-muted)" }}>· {status.connected.replace(/^📱\s*/, "")}</span>}
              {!status.connected && status.statusText && (
                <span style={{ color: "var(--warning)" }}>· {status.statusText.replace(/^📱\s*/, "")}</span>
              )}
              {!status.connected && !status.statusText && status.binding.autoStart && (
                <span style={{ color: "var(--text-dim)" }}>· {t("feishu.notYetConnected")}</span>
              )}
              </div>
              <div className="config-footer-actions">
                {connected ? (
                  <ConfigButton variant="danger" size="small" disabled={busy !== ""} onClick={() => run("disconnect")}>
                    {busy === "disconnect" ? t("feishu.working") : t("feishu.disconnect")}
                  </ConfigButton>
                ) : (
                  <ConfigButton variant="primary" size="small" disabled={busy !== ""} onClick={() => run("connect")}>
                    {busy === "connect" ? t("feishu.working") : t("feishu.connect")}
                  </ConfigButton>
                )}
              </div>
            </div>

            <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 10 }}>
              <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{t("feishu.app")}</span>
                <select
                  style={{ height: 32, border: "1px solid var(--border)", borderRadius: 6, background: "var(--bg-panel)", color: "var(--text)", font: "inherit", fontSize: 13, padding: "0 10px" }}
                  value={app}
                  onChange={(e) => setApp(e.target.value)}
                  disabled={connected || busy !== ""}
                >
                  {options.map((option) => (
                    <option key={option.name || "default"} value={option.name}>
                      {feishuAppLabel(option, t("feishu.defaultApp"))}
                    </option>
                  ))}
                </select>
              </label>
              <div style={{ fontSize: 12, color: "var(--text-muted)", display: "flex", justifyContent: "space-between", gap: 12 }}>
                <span>{t("feishu.autoStart")}</span>
                <span>{status.binding.autoStart ? t("feishu.autoStartOn") : t("feishu.autoStartOff")}</span>
              </div>
              <div style={{ fontSize: 12, color: "var(--text-dim)", fontFamily: "var(--font-mono)", overflowWrap: "anywhere" }} title={status.cwd}>
                {status.cwd}
              </div>
            </div>

            {result && !result.ok && (
              <div style={{ marginTop: 12 }}>
                <ConfigNotice>{result.error ?? t("feishu.refused")}</ConfigNotice>
              </div>
            )}
            {result && result.ok && (
              <div style={{ marginTop: 12 }}>
                <ConfigNotice>{t("feishu.bindingSaved", { dir: ".pi/settings.json" })}</ConfigNotice>
              </div>
            )}
          </>
        )}
      </div>
    </ConfigPanelShell>
  );
}
