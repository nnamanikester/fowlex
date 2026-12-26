"use client";

import { Check, LoaderCircle } from "lucide-react";

import { cn } from "@/lib/utils";

import { birdsText, formatNaira } from "./helpers";

/** The order so far and the one button: pinned to the bottom on a phone, beside the form on a computer. */
export function Summary({
  birds,
  day,
  delivery,
  total,
  exact,
  sending,
  failure,
  floating,
  onPlace,
  className,
}: {
  birds: number;
  day: string;
  delivery: boolean;
  total: number;
  /** Priced per bird: the total is what they pay, not an estimate. */
  exact: boolean;
  sending: boolean;
  failure: string | null;
  floating?: boolean;
  onPlace?: () => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        floating
          ? "fixed inset-x-0 bottom-0 z-30 border-t border-line bg-canvas/95 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md"
          : "rounded-xl border border-line bg-surface p-5 shadow-card",
        className,
      )}
    >
      <div className={cn(floating && "mx-auto max-w-xl")}>
        {failure && (
          <p role="alert" className="mb-2 text-sm font-medium text-danger-fg">
            {failure}
          </p>
        )}
        <div className={cn(floating ? "flex items-center gap-3" : "space-y-4")}>
          <div className="min-w-0 flex-1" aria-live="polite">
            {!floating && <p className="text-sm text-fg-muted">Your order</p>}
            <p className="num truncate text-lg font-bold text-fg-heading">
              {birds ? birdsText(birds) : "Choose your birds"}
              {birds && day
                ? `, ${day.toLowerCase() === "today" || day.toLowerCase() === "tomorrow" ? day.toLowerCase() : day}`
                : ""}
            </p>
            <p className="num text-sm text-fg-muted">
              {birds ? (exact ? formatNaira(total) : `About ${formatNaira(total)}`) : " "}
              {!floating && birds ? (delivery ? ", delivered" : ", collected") : ""}
            </p>
          </div>
          <button
            type={onPlace ? "button" : "submit"}
            onClick={onPlace}
            disabled={sending}
            aria-busy={sending || undefined}
            className={cn(
              "focus-ring relative inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-comb px-5 text-base font-bold text-white shadow-button transition active:scale-[0.98] disabled:cursor-wait disabled:opacity-80",
              !floating && "w-full",
            )}
          >
            {sending ? (
              <LoaderCircle className="size-5 animate-spin" aria-hidden />
            ) : (
              <Check className="size-5" aria-hidden />
            )}
            {sending ? "Placing…" : "Place order"}
          </button>
        </div>
        {!floating && (
          <p className="mt-3 text-xs text-fg-muted">
            You pay when the birds are weighed and handed over. Nothing to pay now.
          </p>
        )}
      </div>
    </div>
  );
}
