import type { AttendanceRow } from "@/lib/people/attendance";
import type { Attendance } from "@/lib/people/attendance-rules";
import type { Outgoing, Stuck } from "@/lib/offline/outbox";

/*
 * Attendance on the phone (docs/offline.md, "People and pay"): one sheet a day on this phone, each
 * mark carrying what the sheet showed when it was opened (`was`), so the server can tell a mark made
 * on another phone since and show both instead of overwriting it.
 */
export const ATTENDANCE_URL = "/api/attendance";

export type Mark = { employeeId: string; status: Attendance | null; was: Attendance | null };

/** The marks that changed from what the sheet showed, each with what it showed. */
export function changedMarks(
  rows: Pick<AttendanceRow, "employeeId" | "status">[],
  marks: Record<string, Attendance | null>,
) {
  return rows
    .filter((r) => (marks[r.employeeId] ?? null) !== r.status)
    .map((r): Mark => ({ employeeId: r.employeeId, status: marks[r.employeeId] ?? null, was: r.status }));
}

/** The day's sheet waiting on this phone, if there is one. */
export function waitingSheetFor(queued: Outgoing[], date: string) {
  return queued.find((q) => q.url === ATTENDANCE_URL && q.body.date === date);
}

/** A day's marks waiting on this phone, by person. */
export function waitingMarks(waiting: Outgoing | undefined): Record<string, Attendance | null> {
  const entries = (waiting?.body.entries ?? []) as Mark[];
  return Object.fromEntries(entries.map((e) => [e.employeeId, e.status]));
}

/**
 * The marks to keep for a day already waiting on this phone: the new ones over the old, each person
 * keeping what the sheet first showed (the server checks against that).
 */
export function mergedMarks(waiting: Outgoing | undefined, marks: Mark[]): Mark[] {
  const before = (waiting?.body.entries ?? []) as Mark[];
  const out = new Map(before.map((m) => [m.employeeId, m]));
  for (const m of marks)
    out.set(m.employeeId, { ...m, was: out.has(m.employeeId) ? out.get(m.employeeId)!.was : m.was });
  return [...out.values()];
}

export type AttendanceClash = { employeeId: string; name: string; saved: Attendance | null; yours: Attendance | null };

/** The marks another phone made that day, as the refusal carries them (null: not that refusal). */
export function clashesOf(stuck: Stuck): AttendanceClash[] | null {
  if (stuck.code !== "attendance_changed") return null;
  const entries = (stuck.details as { entries?: AttendanceClash[] } | undefined)?.entries;
  return entries?.length ? entries : null;
}
