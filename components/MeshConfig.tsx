"use client";

import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useI18n } from "@/hooks/useI18n";
import type { SessionInfo } from "@/lib/types";
import { readJsonOrThrow } from "@/lib/fetch-json";
import { errorMessage } from "@/lib/errors";
import { shortenPath } from "@/lib/display-path";
import { ConfigSessionPicker, nodeNameFromCwd } from "./ConfigSessionPicker";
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

interface MeshNode {
  name: string;
  at: string;
  sessionId: string;
  sessionFile: string;
  cwd: string;
  sessionName: string;
  exists: boolean;
  online: boolean;
  statusText: string | null;
}
interface Overview { nodes: MeshNode[] }
type Selection = { kind: "node"; name: string } | { kind: "add"; picked?: SessionInfo } | null;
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
const NAME_RE = /^[a-z][a-z0-9-]{0,63}$/;

/**
 * Settings › Mesh: which sessions are nodes on the local pi network, so the others can find and
 * ask them. The pi-mesh extension owns every registration; this page reads its state and asks
 * sessions to run `/mesh start` / `/mesh stop`.
 */
export function MeshConfig({ embedded, onClose }: { embedded: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const [data, setData] = useState<Overview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selection>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const [nameDraft, setNameDraft] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await fetch("/api/mesh").then((res) => readJsonOrThrow<Overview>(res)));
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

  const nodes = useMemo(() => data?.nodes ?? [], [data]);
  const registeredFiles = useMemo(() => new Set(nodes.map((n) => n.sessionFile)), [nodes]);
  const takenNames = useMemo(() => new Set(nodes.map((n) => n.name)), [nodes]);
  const selected = selection?.kind === "node" ? nodes.find((n) => n.name === selection.name) ?? null : null;
  const picked = selection?.kind === "add" && selection.picked ? selection.picked : null;

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setNotice(null);
    try {
      await work();
    } catch (error) {
      setNotice({ text: errorMessage(error), tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  const bringUp = (sessionId: string, name: string) => run(async () => {
    const next = await fetch("/api/mesh/nodes", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId, name }),
    }).then((res) => readJsonOrThrow<Overview & { ok: boolean; error?: string }>(res));
    setData(next);
    if (!next.ok) {
      setNotice({ text: next.error ?? t("mesh.notOnline"), tone: "warning" });
      return;
    }
    setNotice({ text: t("mesh.nodeAdded", { name }), tone: "default" });
    setSelection({ kind: "node", name });
  });

  const takeDown = (node: MeshNode) => run(async () => {
    if (!node.sessionId) {
      // The session file is gone: the extension forgets it at its next start; nothing to run.
      setSelection(null);
      return;
    }
    const next = await fetch("/api/mesh/nodes", {
      method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: node.sessionId }),
    }).then((res) => readJsonOrThrow<Overview & { ok: boolean; error?: string }>(res));
    setData(next);
    setSelection(null);
    setNotice(next.ok ? { text: t("mesh.nodeStopped", { name: node.name }), tone: "default" } : { text: next.error ?? t("mesh.notOnline"), tone: "warning" });
  });

  // ── the left list ────────────────────────────────────────────────────────
  const sidebar = (
    <ConfigSidebar>
      <ConfigSidebarList>
        <div className="config-sidebar-group">
          <ConfigSidebarGroupLabel>{t("mesh.nodesGroup")}</ConfigSidebarGroupLabel>
          {nodes.length === 0 && !loadError && <ConfigSidebarText className="is-muted">{t("mesh.empty")}</ConfigSidebarText>}
          {nodes.map((node) => (
            <ConfigSidebarItem key={node.sessionFile} active={selection?.kind === "node" && selection.name === node.name} onClick={() => setSelection({ kind: "node", name: node.name })}>
              <ConfigStatusDot active={node.online} />
              <ConfigSidebarText className="is-grow">{node.name}</ConfigSidebarText>
              <ConfigSidebarText className="config-sidebar-tag" title={node.sessionName}>{node.sessionName || node.sessionId.slice(0, 12)}</ConfigSidebarText>
            </ConfigSidebarItem>
          ))}
        </div>
      </ConfigSidebarList>
      <ConfigListAction active={selection?.kind === "add"} onClick={() => { setSelection({ kind: "add" }); setNameDraft(""); }}>{t("mesh.addNode")}</ConfigListAction>
    </ConfigSidebar>
  );

  // ── the right pane ───────────────────────────────────────────────────────
  let detail: ReactNode = <ConfigEmptyState>{t("mesh.emptyDetail")}</ConfigEmptyState>;
  let footerStatus: ReactNode = null;
  let footerActions: ReactNode = null;

  if (loadError) {
    detail = <ConfigNotice>{loadError}</ConfigNotice>;
  } else if (!data) {
    detail = <ConfigNotice>{t("mesh.loading")}</ConfigNotice>;
  } else if (selection?.kind === "add") {
    if (picked) {
      const name = nameDraft.trim();
      const nameTaken = takenNames.has(name);
      const canBringUp = NAME_RE.test(name) && !nameTaken && !busy;
      detail = (
        <ConfigDetailStack>
          <ConfigDetailHeader>
            <ConfigDetailHeaderInfo><ConfigDetailTitle>{picked.name || picked.firstMessage || picked.id.slice(0, 12)}</ConfigDetailTitle></ConfigDetailHeaderInfo>
          </ConfigDetailHeader>
          <ConfigField label={t("mesh.nodeName")}>
            <input aria-label={t("mesh.nodeName")} style={inputStyle} value={nameDraft} placeholder={t("mesh.nodeNamePlaceholder")}
              spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off" autoFocus
              onChange={(e) => setNameDraft(e.target.value.trim().toLowerCase())} />
          </ConfigField>
          {nameTaken && <ConfigNotice>{t("mesh.nameTaken", { name })}</ConfigNotice>}
          <ConfigDetailGrid>
            <ConfigDetailGridRow label={t("mesh.directory")} mono>{shortenPath(picked.cwd)}</ConfigDetailGridRow>
          </ConfigDetailGrid>
        </ConfigDetailStack>
      );
      footerActions = <ConfigButton variant="primary" disabled={!canBringUp} onClick={() => void bringUp(picked.id, name)}>{t("mesh.bringUp")}</ConfigButton>;
    } else {
      detail = (
        <ConfigDetailStack>
          <ConfigDetailHeader>
            <ConfigDetailHeaderInfo><ConfigDetailTitle>{t("mesh.pickSession")}</ConfigDetailTitle></ConfigDetailHeaderInfo>
          </ConfigDetailHeader>
          <ConfigSessionPicker
            excludeFiles={registeredFiles}
            onPick={(s) => { setSelection({ kind: "add", picked: s }); setNameDraft(nodeNameFromCwd(s.cwd)); }}
            labels={{ search: t("mesh.searchSessions"), none: t("mesh.noSessions"), list: t("mesh.pickSession") }}
          />
        </ConfigDetailStack>
      );
    }
  } else if (selected) {
    const status = selected.online
      ? t("mesh.online")
      : selected.exists
        ? (selected.statusText?.replace(/^[⚠️🔌🔁]\s*pi-mesh[：:]?\s*/, "") || t("mesh.offline"))
        : t("mesh.sessionMissing");
    detail = (
      <ConfigDetailStack>
        <ConfigDetailHeader>
          <ConfigDetailHeaderInfo><ConfigStatusDot active={selected.online} /><ConfigDetailTitle>{selected.name}</ConfigDetailTitle></ConfigDetailHeaderInfo>
          <ConfigDetailActions>
            {selected.online
              ? <ConfigButton variant="danger" size="small" disabled={busy || !selected.sessionId} onClick={() => { if (window.confirm(t("mesh.stopConfirm", { name: selected.name }))) void takeDown(selected); }}>{t("mesh.stop")}</ConfigButton>
              : selected.exists && <ConfigButton variant="primary" size="small" disabled={busy || !selected.sessionId} onClick={() => void bringUp(selected.sessionId, selected.name)}>{t("mesh.bringUp")}</ConfigButton>}
          </ConfigDetailActions>
        </ConfigDetailHeader>
        <ConfigDetailGrid>
          <ConfigDetailGridRow label={t("mesh.status")} tone={selected.online ? "plain" : "muted"}>{status}</ConfigDetailGridRow>
          <ConfigDetailGridRow label={t("mesh.session")}>{selected.sessionName || selected.sessionId.slice(0, 12)}</ConfigDetailGridRow>
          {selected.cwd && <ConfigDetailGridRow label={t("mesh.directory")} mono>{shortenPath(selected.cwd)}</ConfigDetailGridRow>}
        </ConfigDetailGrid>
      </ConfigDetailStack>
    );
    footerStatus = selected.online ? t("mesh.footerOnline") : selected.exists ? t("mesh.footerOffline") : null;
  }

  return (
    <ConfigPanelShell embedded={embedded} title={t("common.mesh")} closeLabel={t("mesh.close")} onClose={onClose}>
      <ConfigSplitView>
        {sidebar}
        <ConfigDetail>
          <ConfigDetailStack className="is-fill">{detail}</ConfigDetailStack>
        </ConfigDetail>
      </ConfigSplitView>
      <ConfigFooter status={<ConfigFooterStatus summary={busy ? t("mesh.working") : notice?.text ?? footerStatus ?? ""} tone={notice?.tone === "error" ? "error" : notice?.tone === "warning" ? "warning" : "default"} />}>
        {footerActions}
      </ConfigFooter>
    </ConfigPanelShell>
  );
}
