/** Sent on window when the server refused a change with 403 `read_only` (src/lib/read-only.tsx). */
export const READ_ONLY_EVENT = "fowlex:read-only";

/** Tells the shell a change was refused because the business only reads, so it shows the plans. */
export function announceReadOnly() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(READ_ONLY_EVENT));
}
