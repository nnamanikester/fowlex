"use client";

import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { type Stuck, dismiss, retry } from "@/lib/offline/outbox";
import { type AttendanceClash } from "@/lib/people/attendance-offline";
import { ATTENDANCE_LABELS } from "@/lib/people/attendance-rules";

const said = (a: AttendanceClash["saved"]) => (a ? ATTENDANCE_LABELS[a] : "Not marked");

/**
 * A day's attendance marked on this phone that another phone marked too (docs/offline.md, "People
 * and pay"): each person both ways, to keep what's saved or this phone's.
 */
export function AttendanceConflict({ stuck, clashes }: { stuck: Stuck; clashes: AttendanceClash[] }) {
  return (
    <li className="space-y-2 rounded-lg bg-danger-subtle px-2.5 py-2">
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-fg">{stuck.label} was marked on another phone too</span>
          <span className="block text-fg-muted">Which should Fowlex keep?</span>
        </span>
        <button
          type="button"
          aria-label={`Throw away ${stuck.label}`}
          onClick={() => dismiss(stuck.requestId)}
          className="focus-ring grid size-7 shrink-0 place-items-center rounded-md text-fg-subtle hover:bg-surface"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      </div>
      <ul className="space-y-1 text-sm" aria-label="Marked both ways">
        {clashes.map((c) => (
          <li key={c.employeeId}>
            <span className="font-semibold text-fg">{c.name}</span>
            <span className="text-fg-muted">
              : saved already {said(c.saved)}, on this phone {said(c.yours)}
            </span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" variant="secondary" changes={false} onClick={() => dismiss(stuck.requestId)}>
          Keep what&apos;s saved
        </Button>
        <Button size="sm" changes={false} onClick={() => retry(stuck.requestId, { ...stuck.body, force: true })}>
          Keep this phone&apos;s
        </Button>
      </div>
    </li>
  );
}
