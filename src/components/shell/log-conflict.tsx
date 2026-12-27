"use client";

import * as React from "react";
import { X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { apiRequest, asProblem } from "@/lib/auth/client";
import { LOGS, addedTo, numbersOf, numbersWords } from "@/lib/logs/offline";
import type { SavedLog } from "@/lib/logs/service/checks";
import { type Stuck, dismiss, enqueue, flushOutbox } from "@/lib/offline/outbox";
import type { Paged } from "@/lib/paging";

const newRequestId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;

/** The log saved for those days, as the refusal carries it (null: it didn't say). */
export const savedOf = (stuck: Stuck) => (stuck.details as { saved?: SavedLog } | undefined)?.saved ?? null;

/**
 * A day logged on this phone that another phone logged first (docs/offline.md, "The daily log"):
 * both, side by side, to keep what's saved, keep this phone's, or add this phone's birds and eggs to
 * it. Whatever is chosen is sent as a change to the saved log, from its version, so nothing is lost
 * or overwritten without being seen.
 */
export function LogConflict({ stuck }: { stuck: Stuck }) {
  const saved = savedOf(stuck)!;
  const [busy, setBusy] = React.useState<"mine" | "add" | null>(null);
  const mine = { ...stuck.body };
  delete mine.requestId;
  const change = (body: Record<string, unknown>, version: number, label: string) => {
    enqueue({
      requestId: newRequestId(),
      url: `${LOGS}/${saved.id}`,
      method: "PATCH",
      version,
      body,
      label,
      savedAt: new Date().toISOString(),
      farm: stuck.farm ?? null,
    });
    dismiss(stuck.requestId);
    void flushOutbox();
  };
  const addMine = async () => {
    setBusy("add");
    try {
      // The saved log as it is now, whole, so everything but the birds and eggs stays as saved.
      const page = await apiRequest<Paged<Record<string, unknown> & { id: string; version: number }>>(
        `${LOGS}?batchId=${encodeURIComponent(String(stuck.body.batchId))}&date=${saved.date}`,
        "GET",
        undefined,
        { farm: stuck.farm ?? null },
      );
      const now = page.rows.find((r) => r.id === saved.id);
      if (!now) throw { status: 404, code: "not_found", message: "The saved log isn't there any more." };
      const rest: Record<string, unknown> = { ...now };
      delete rest.id;
      delete rest.version;
      delete rest.sold;
      change(addedTo(rest, mine), now.version, `${stuck.label}, both added`);
    } catch (e) {
      toast.error(asProblem(e).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <li className="space-y-2 rounded-lg bg-danger-subtle px-2.5 py-2">
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-fg">{stuck.label} was logged on another phone too</span>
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
      <dl className="grid gap-1 text-sm">
        <div>
          <dt className="font-semibold text-fg">Saved already</dt>
          <dd className="text-fg-muted">{numbersWords(saved)}</dd>
        </div>
        <div>
          <dt className="font-semibold text-fg">On this phone</dt>
          <dd className="text-fg-muted">{numbersWords(numbersOf(mine))}</dd>
        </div>
      </dl>
      <div className="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          variant="secondary"
          changes={false}
          disabled={!!busy}
          onClick={() => dismiss(stuck.requestId)}
        >
          Keep what&apos;s saved
        </Button>
        <Button
          size="sm"
          changes={false}
          disabled={!!busy}
          onClick={() => change(mine, saved.version, `${stuck.label}, this phone's`)}
        >
          Keep this phone&apos;s
        </Button>
        <Button size="sm" changes={false} loading={busy === "add"} disabled={!!busy} onClick={() => void addMine()}>
          Add them together
        </Button>
      </div>
    </li>
  );
}
