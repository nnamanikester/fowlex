"use client";

import { type Sent, sendOrKeep } from "@/lib/offline/outbox";

/*
 * A change made once and rarely (a setting, a farm's name, a price list, your name) saved on the
 * phone first like every other save (docs/offline.md, "Settings, account and help"): with a signal
 * it's sent at once; with none it's kept and sent when there is one, and the screen shows it as
 * changed meanwhile.
 */

/** What a change kept on the phone says. */
export const KEPT_ON_PHONE = "Saved on this phone. It sends by itself when you're online.";

const newRequestId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/** Sends a change now, or keeps it on the phone with no signal. A refusal is thrown as ever. */
export function changeOrKeep<T>(
  url: string,
  body: Record<string, unknown>,
  {
    label,
    method = "PATCH",
    version,
    farm,
  }: { label: string; method?: "PATCH" | "POST" | "DELETE"; version?: number; farm?: string | null },
): Promise<Sent<T>> {
  return sendOrKeep<T>(url, body, { requestId: newRequestId(), label, method, version, farm });
}

/** The toast for a change: saved, or kept on the phone. */
export const savedWords = (sent: Sent<unknown>, saved = "Saved.") => (sent.queued ? KEPT_ON_PHONE : saved);
