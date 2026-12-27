"use client";

import * as React from "react";
import { CloudOff, RefreshCw, TriangleAlert, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Popover } from "@/components/ui/popover";
import { type Outgoing, forgetDropped, useOutbox, waitingOn } from "@/lib/offline/outbox";
import { StuckAdd } from "./stuck-add";
import { cn } from "@/lib/utils";

/** Whether the phone has a signal, as the browser sees it (true while rendering on the server). */
function useOnline() {
  return React.useSyncExternalStore(
    (on) => {
      window.addEventListener("online", on);
      window.addEventListener("offline", on);
      return () => {
        window.removeEventListener("online", on);
        window.removeEventListener("offline", on);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}

const droppedTitle = (dropped: Outgoing[]) =>
  dropped.length === 1 ? "1 save on this phone wasn't sent" : `${dropped.length} saves on this phone weren't sent`;
const droppedDetail = (dropped: Outgoing[]) =>
  `${dropped.length === 1 ? "It was" : "They were"} saved before Fowlex kept who saved what, so we can't tell whose ${
    dropped.length === 1 ? "it is" : "they are"
  }. Please record ${dropped.length === 1 ? "it" : "them"} again if ${
    dropped.length === 1 ? "it's" : "they're"
  } yours: ${dropped.map((d) => d.label).join("; ")}.`;

/**
 * "1 thing is saved on this phone and will send on its own when the signal is back.", "2 things are
 * … on their own …", or "… and being sent." with a signal.
 */
export function sendingWords(count: number, online: boolean) {
  const one = count === 1;
  return `${one ? "1 thing is" : `${count} things are`} saved on this phone and ${
    online ? "being sent" : `will send on ${one ? "its" : "their"} own when the signal is back`
  }.`;
}

/**
 * In the header: no signal, and what's waiting on this phone to be sent (it goes by itself when
 * the signal is back, or on Send now), and anything the farm's server refused. Hidden when
 * there's a signal and nothing waiting.
 */
export function OutboxIndicator() {
  const online = useOnline();
  const [open, setOpen] = React.useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const { queued, failed, sending, flush, dismiss, dropped, retry, sendWithInstead } = useOutbox({
    onSent: (sent) => {
      router.refresh();
      // The daily log says so itself for the logs it sent.
      if (pathname === "/log" && sent.every((s) => s.url === "/api/logs")) return;
      toast.success(sent.length === 1 ? `Sent: ${sent[0].label}.` : `${sent.length} things saved offline are sent.`);
    },
  });
  // Saves from before the phone kept who made them: not sent, said once, so they can be redone.
  React.useEffect(() => {
    if (!dropped.length) return;
    toast.warning(droppedTitle(dropped), {
      id: "outbox-dropped",
      description: droppedDetail(dropped),
      duration: Infinity,
      closeButton: true,
    });
    forgetDropped();
  }, [dropped]);
  if (online && !queued.length && !failed.length) return null;
  const waiting = queued.length;
  // Waiting for an add that was refused: they go once it's put right, not before.
  const held = queued.filter((q) => q.after?.some((d) => failed.some((f) => f.requestId === d.requestId))).length;
  const moving = waiting - held;
  const label = !online
    ? waiting
      ? `No signal: ${waiting} waiting to send`
      : "No signal"
    : failed.length
      ? `${failed.length} not sent`
      : `${waiting} waiting to send`;

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      label="Saved on this phone"
      align="end"
      className="w-[min(22rem,calc(100vw-1.5rem))] p-3"
      anchor={
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          aria-label={label}
          className={cn(
            "focus-ring inline-flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-sm font-semibold",
            failed.length
              ? "border-danger-line bg-danger-subtle text-danger-fg"
              : "border-warning-line bg-warning-subtle text-warning-fg",
          )}
        >
          {failed.length ? (
            <TriangleAlert className="size-4" aria-hidden />
          ) : (
            <CloudOff className="size-4" aria-hidden />
          )}
          <span className="num">{failed.length || waiting || ""}</span>
          <span className="hidden sm:inline">{!online ? "Offline" : failed.length ? "Not sent" : "Waiting"}</span>
        </button>
      }
    >
      <div className="space-y-3 text-sm">
        <p className="text-fg-muted">
          {!online ? "No signal right now. " : ""}
          {moving ? `${sendingWords(moving, online)} ` : ""}
          {held
            ? `${held === 1 ? "1 thing waits" : `${held} things wait`} on this phone until what's below is put right.`
            : !waiting && !failed.length
              ? "Anything you record is kept on this phone and sent when the signal is back."
              : ""}
        </p>
        {waiting > 0 && (
          <ul aria-label="Waiting to send" className="space-y-1">
            {queued.map((q) => {
              // Waiting for a customer or supplier added with no signal: until it's in, or put right.
              const first = q.after
                ?.map((d) => [...queued, ...failed].find((o) => o.requestId === d.requestId))
                .find(Boolean);
              return (
                <li key={q.requestId} className="rounded-lg bg-surface-subtle px-2.5 py-1.5 text-fg">
                  <span className="block truncate">{q.label}</span>
                  {first && (
                    <span className="block text-xs text-fg-muted">After {first.adds?.name ?? first.label}</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {failed.length > 0 && (
          <ul aria-label="Not sent" className="space-y-1.5">
            {failed.map((f) =>
              f.adds ? (
                <StuckAdd
                  key={f.requestId}
                  stuck={f}
                  waiting={waitingOn(f.requestId, queued)}
                  onRetry={(body) => retry(f.requestId, body)}
                  onUseInstead={(id) => sendWithInstead(f.requestId, id)}
                  onDismiss={() => dismiss(f.requestId)}
                />
              ) : (
                <li key={f.requestId} className="flex items-start gap-2 rounded-lg bg-danger-subtle px-2.5 py-1.5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-fg">{f.label}</span>
                    <span className="block text-danger-fg">{f.message}</span>
                  </span>
                  <button
                    type="button"
                    aria-label={`Dismiss ${f.label}`}
                    onClick={() => dismiss(f.requestId)}
                    className="focus-ring grid size-7 shrink-0 place-items-center rounded-md text-fg-subtle hover:bg-surface"
                  >
                    <X className="size-3.5" aria-hidden />
                  </button>
                </li>
              ),
            )}
          </ul>
        )}
        {waiting > 0 && (
          <Button size="sm" fullWidth loading={sending} disabled={!online} onClick={() => void flush()}>
            <RefreshCw /> Send now
          </Button>
        )}
      </div>
    </Popover>
  );
}
