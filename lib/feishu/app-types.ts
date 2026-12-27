/** Client-safe: the shape of one Feishu app as the dialog lists it (no Node imports here). */
export interface FeishuApp {
  /** File name under `apps/`; `""` for the default app (the extension's `credentials.json`). */
  name: string;
  /** The bot's App ID as Feishu shows it (`cli_…`); null when the file does not carry a valid one. */
  appId: string | null;
  /** What Feishu calls the bot (from `bot/v3/info`); null before it has been fetched. */
  botName?: string | null;
}

import { sliceText } from "@/lib/text-cut";

/** `cli_a9f6…ceb`: enough to recognise the bot in the Feishu console, not the whole id. */
export function maskAppId(appId: string | null): string {
  if (!appId) return "";
  return `${sliceText(appId, 0, 8)}…${sliceText(appId, Math.max(8, appId.length - 3))}`;
}
