"use client";

import * as React from "react";
import { TriangleAlert } from "lucide-react";

import { FormAlert } from "@/components/auth/form-alert";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { asProblem } from "@/lib/auth/client";
import { cn } from "@/lib/utils";

/** The fewest characters a reason may have: the same floor the console's audit log asks for. */
export const REASON_MIN_CHARS = 10;

/**
 * How staff make a change that matters (a refund, a pause, a suspension): a sheet beside the page
 * that says what happens, in figures (`consequences`), asks why (kept in the audit log; at least
 * ten characters unless `reason={false}`), any details the change needs (`children`), and for the
 * few that can't be undone, the business's name typed (`typeToConfirm`). The button names the
 * action. `onConfirm` gets the reason; while it runs the button spins; if it throws, the sheet stays
 * open with the error, so a failure never looks like it worked.
 */
export function ConfirmSheet({
  open,
  onClose,
  title,
  subtitle,
  consequences,
  confirmLabel,
  onConfirm,
  destructive = false,
  reason = true,
  reasonLabel = "Why",
  reasonHint = "Kept in the audit log with your name.",
  typeToConfirm,
  ready = true,
  notReadyReason,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: React.ReactNode;
  /** What happens, one line each: "₦12,500 goes back to the card ending 4242." */
  consequences: React.ReactNode[];
  confirmLabel: string;
  onConfirm: (reason: string) => Promise<unknown> | void;
  destructive?: boolean;
  /** False when a change needs no reason (it's still audited). */
  reason?: boolean;
  reasonLabel?: string;
  reasonHint?: string;
  /** For what can't be undone: the words to type (a business's name) before the button wakes. */
  typeToConfirm?: string;
  /** The details in `children` are complete. */
  ready?: boolean;
  /** Why the button can't be pressed yet, when `ready` is false. */
  notReadyReason?: string;
  children?: React.ReactNode;
}) {
  const [why, setWhy] = React.useState("");
  const [typed, setTyped] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const ids = { why: React.useId(), hint: React.useId(), typed: React.useId() };

  // Each opening starts afresh: reset while rendering, not in an effect.
  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setWhy("");
      setTyped("");
      setProblem(null);
    }
  }

  const short = reason && why.trim().length < REASON_MIN_CHARS;
  const untyped = !!typeToConfirm && typed.trim().toLowerCase() !== typeToConfirm.trim().toLowerCase();
  const blocked = short
    ? `Say why, in at least ${REASON_MIN_CHARS} characters.`
    : untyped
      ? `Type ${typeToConfirm} first.`
      : !ready
        ? (notReadyReason ?? "Fill in the details first.")
        : null;

  const close = () => !busy && onClose();
  const submit = async () => {
    if (blocked) return;
    setBusy(true);
    setProblem(null);
    try {
      await onConfirm(why.trim());
      onClose();
    } catch (e) {
      setProblem(asProblem(e).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={close}
      title={title}
      subtitle={subtitle}
      fit
      footer={
        <div className="flex gap-2">
          <Button variant="secondary" onClick={close} disabled={busy} className="flex-1 sm:flex-none">
            Cancel
          </Button>
          <Button
            variant={destructive ? "danger" : "primary"}
            loading={busy}
            disabled={!!blocked}
            reason={blocked ?? undefined}
            onClick={submit}
            className="flex-1 sm:ml-auto sm:flex-none"
          >
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <form
        noValidate
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <section
          aria-label="What happens"
          className={cn(
            "rounded-xl border p-4",
            destructive ? "border-danger-line bg-danger-subtle/60" : "border-line bg-surface-subtle",
          )}
        >
          <p
            className={cn(
              "flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em]",
              destructive ? "text-danger-fg" : "text-fg-muted",
            )}
          >
            {destructive && <TriangleAlert className="size-3.5" aria-hidden />}
            What happens
          </p>
          <ul className="mt-2 space-y-1.5 text-sm leading-6 text-fg">
            {consequences.map((line, i) => (
              <li key={i} className="flex gap-2">
                <span aria-hidden className="mt-2.5 size-1 shrink-0 rounded-full bg-fg-subtle" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </section>

        {children}

        {reason && (
          <div className="space-y-1.5">
            <label htmlFor={ids.why} className="text-sm font-semibold text-fg">
              {reasonLabel}
            </label>
            <textarea
              id={ids.why}
              value={why}
              onChange={(e) => setWhy(e.target.value)}
              aria-describedby={ids.hint}
              rows={3}
              maxLength={500}
              className="block w-full resize-y rounded-lg border border-line-strong bg-surface px-3 py-2.5 text-[16px] text-fg shadow-button outline-none transition placeholder:text-fg-subtle focus:border-brand focus:ring-4 focus:ring-brand/15 sm:text-sm"
              placeholder="What happened, and who asked"
            />
            <p id={ids.hint} className="flex justify-between gap-3 text-xs text-fg-subtle">
              <span>{reasonHint}</span>
              <span className={cn("num shrink-0", short && why.length > 0 && "text-warning-fg")}>
                {why.trim().length < REASON_MIN_CHARS
                  ? `${REASON_MIN_CHARS - why.trim().length} more to go`
                  : `${why.trim().length} characters`}
              </span>
            </p>
          </div>
        )}

        {typeToConfirm && (
          <div className="space-y-1.5">
            <label htmlFor={ids.typed} className="text-sm font-semibold text-fg">
              Type <span className="font-mono text-fg-heading">{typeToConfirm}</span> to confirm
            </label>
            <input
              id={ids.typed}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              className="min-h-11 w-full rounded-lg border border-line-strong bg-surface px-3 text-[16px] text-fg shadow-button outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/15 sm:text-sm"
            />
          </div>
        )}

        {problem && <FormAlert title={problem} />}
      </form>
    </Sheet>
  );
}
