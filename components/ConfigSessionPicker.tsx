"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type { SessionInfo } from "@/lib/types";
import { readJsonOrThrow } from "@/lib/fetch-json";
import { shortenPath } from "@/lib/display-path";
import { ConfigSidebarItem, ConfigSidebarText } from "./SettingsUi";

/** How many sessions the picker lists; the rest are one search away. */
const PICKER_LIMIT = 30;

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

/** Whether a session can stand for itself in a setting: a subagent's or a side chat's run is someone else's. */
export function isStandaloneSession(session: SessionInfo): boolean {
  return session.relation?.kind !== "subagent" && session.relation?.kind !== "side";
}

/** A name derived from a directory the way the pi-mesh extension does: last segment, lower-cased, letters/digits/-, letter first. */
export function nodeNameFromCwd(cwd: string): string {
  const base = cwd.replace(/\/+$/, "").split("/").pop() ?? "node";
  const clean = base.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/^[^a-z]+/, "").slice(0, 64);
  return clean || "node";
}

/**
 * A search box over the person's sessions, for settings pages that act on one: put it on Feishu,
 * make it a mesh node. Lists standalone sessions that are not in `excludeFiles`, newest first.
 */
export function ConfigSessionPicker({ excludeFiles, onPick, labels }: {
  excludeFiles: ReadonlySet<string>;
  onPick: (session: SessionInfo) => void;
  labels: { search: string; none: string; list: string };
}) {
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/sessions") // the sidebar's own list, cached: the summary one carries no session names
      .then((res) => readJsonOrThrow<{ sessions: SessionInfo[] }>(res))
      .then((body) => { if (!cancelled) setSessions(body.sessions); })
      .catch(() => { if (!cancelled) setSessions([]); });
    return () => { cancelled = true; };
  }, []);

  const candidates = useMemo(() => {
    if (!sessions) return null;
    const q = query.trim().toLowerCase();
    return sessions
      .filter((s) => isStandaloneSession(s) && !excludeFiles.has(s.path))
      .filter((s) => !q || (s.name || s.firstMessage || s.id).toLowerCase().includes(q) || s.cwd.toLowerCase().includes(q))
      .sort((a, b) => (a.modified < b.modified ? 1 : a.modified > b.modified ? -1 : 0))
      .slice(0, PICKER_LIMIT);
  }, [sessions, query, excludeFiles]);

  return (
    <>
      <input aria-label={labels.search} style={inputStyle} value={query} placeholder={labels.search} autoFocus
        onChange={(e) => setQuery(e.target.value)} />
      <div className="feishu-session-picker" role="listbox" aria-label={labels.list}>
        {candidates === null && <ConfigSidebarText className="is-muted">…</ConfigSidebarText>}
        {candidates !== null && candidates.length === 0 && <ConfigSidebarText className="is-muted">{labels.none}</ConfigSidebarText>}
        {candidates?.map((s) => (
          <ConfigSidebarItem key={s.id} onClick={() => onPick(s)}>
            <ConfigSidebarText className="is-grow" title={s.cwd}>{s.name || s.firstMessage || s.id.slice(0, 12)}</ConfigSidebarText>
            <ConfigSidebarText className="config-sidebar-tag">{shortenPath(s.cwd)}</ConfigSidebarText>
          </ConfigSidebarItem>
        ))}
      </div>
    </>
  );
}
