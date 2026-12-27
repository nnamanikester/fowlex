"use client";

import Link from "next/link";
import { ChevronRight, CloudOff } from "lucide-react";

import { useFlows } from "@/components/flow/frame";
import { useOutbox } from "@/lib/offline/outbox";
import { doneOnPhone } from "@/lib/today/on-phone";
import type { Need } from "@/lib/today/service";

const ROW = "focus-ring flex w-full items-center gap-3 px-5 py-3 text-left font-medium text-fg hover:bg-surface-subtle";

/**
 * One thing that needs someone. When doing it is a flow (buying what's running low), it opens right
 * here through the flow host and comes back to Today; otherwise it's the screen where it's done.
 */
export function NeedRow({ need }: { need: Need }) {
  const flows = useFlows();
  const { queued } = useOutbox();
  // Done on this phone with no signal: ticked at once, until it sends.
  const onPhone = doneOnPhone(need, queued);
  if (onPhone && onPhone.done === onPhone.of)
    return (
      <p className="flex items-center gap-3 px-5 py-3 font-medium text-fg-muted">
        <CloudOff className="size-4 shrink-0 text-warning-fg" aria-hidden />
        <span className="min-w-0 flex-1">
          {need.key === "log" ? "Logged" : "Done"} on this phone. It sends by itself when you&apos;re online.
        </span>
      </p>
    );
  const inner = (
    <>
      <span className="size-2 shrink-0 rounded-full bg-warning" aria-hidden />
      <span className="min-w-0 flex-1">
        {need.text}
        {onPhone?.done ? <span className="text-fg-muted"> ({onPhone.done} on this phone)</span> : null}
      </span>
      <ChevronRight className="size-4 text-fg-subtle" aria-hidden />
    </>
  );
  if (need.open && flows.can(need.open.kind))
    return (
      <button
        type="button"
        className={ROW}
        onClick={() => flows.open(need.open!.kind, { prefill: need.open!.prefill })}
      >
        {inner}
      </button>
    );
  return (
    <Link href={need.href} className={ROW}>
      {inner}
    </Link>
  );
}
