"use client";

import { CloudOff, RotateCw, X } from "lucide-react";

import { FormAlert } from "@/components/auth";
import { Button } from "@/components/ui/button";

import { type LogFormModel } from "./log-form-actions";

/** Logs saved on this phone, waiting to send, and any that couldn't be sent. */
export function OutboxNotice({ m }: { m: LogFormModel }) {
  const { outbox } = m;
  return (
    <>
      {outbox.queued.length > 0 && (
        <div
          role="status"
          className="flex items-center gap-3 rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 text-sm"
        >
          <CloudOff className="size-5 shrink-0 text-warning-fg" aria-hidden />
          <span className="flex-1 text-fg">
            {outbox.queued.length === 1 ? "1 log is" : `${outbox.queued.length} logs are`} saved on this phone, waiting
            for a signal. {outbox.queued.length === 1 ? "It sends" : "They send"} by itself.
          </span>
          <Button size="sm" variant="secondary" loading={outbox.sending} onClick={() => void outbox.flush()}>
            <RotateCw /> Send now
          </Button>
        </div>
      )}
      {outbox.failed.map((f) => (
        <FormAlert key={f.requestId} title={`${f.label} couldn't be sent`}>
          <p>{f.message}</p>
          <button
            type="button"
            className="mt-1 inline-flex items-center gap-1 font-semibold"
            onClick={() => outbox.dismiss(f.requestId)}
          >
            <X className="size-3.5" aria-hidden /> Dismiss
          </button>
        </FormAlert>
      ))}
    </>
  );
}
