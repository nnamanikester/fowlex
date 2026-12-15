"use client";

import * as React from "react";
import { ViewTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronRight, X } from "lucide-react";

import { CodeInput } from "./code-input";
import { LinkButton } from "@/components/ui/button";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import type { Checklist as ChecklistData } from "@/lib/onboarding/checklist";
import { cn } from "@/lib/utils";

/**
 * Getting started (6.6): a card on the Overview with what to do first and anything setup skipped.
 * Each item opens the screen that does it, and ticks itself once it's done in the books; the card
 * shows how far along they are, can be closed, and is gone when everything is done.
 */
export function Checklist({ data }: { data: ChecklistData }) {
  const router = useRouter();
  const [closed, setClosed] = React.useState(false);
  const [confirming, setConfirming] = React.useState(false);
  const [code, setCode] = React.useState("");
  const [problem, setProblem] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  if (closed) return null;
  const share = data.done / data.total;
  const next = data.items.find((i) => !i.done);

  async function close() {
    setClosed(true);
    await apiRequest("/api/setup/checklist", "DELETE").catch(() => setClosed(false));
  }

  async function startConfirming() {
    setConfirming(true);
    setProblem(null);
    await apiRequest("/api/auth/signup/code", "POST").catch((e: AuthError) =>
      // A code sent a moment ago is still good: say nothing.
      e.code === "too_soon" ? undefined : setProblem(e.message),
    );
  }

  async function confirm(value: string) {
    setBusy(true);
    setProblem(null);
    try {
      await apiRequest("/api/auth/signup/confirm", "POST", { code: value });
      setConfirming(false);
      router.refresh();
    } catch (e) {
      setCode("");
      setProblem((e as AuthError).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    // Arriving from setup's done screen, its summary becomes this card.
    <ViewTransition name="farm-ready" share="morph" default="none">
      <section
        aria-labelledby="getting-started"
        className="rounded-xl border border-line bg-surface p-5 shadow-card sm:p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <h2 id="getting-started" className="text-lg font-bold text-fg-heading">
              Get your farm going
            </h2>
            <p className="text-sm text-fg-muted">
              {data.done} of {data.total} done{next ? `. Next: ${next.title.toLowerCase()}.` : "."}
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Close getting started"
            className="focus-ring -mr-2 -mt-2 grid size-11 shrink-0 place-items-center rounded-xl text-fg-subtle hover:bg-surface-subtle hover:text-fg"
          >
            <X className="size-5" />
          </button>
        </div>
        <div
          role="progressbar"
          aria-label="Getting started"
          aria-valuemin={0}
          aria-valuemax={data.total}
          aria-valuenow={data.done}
          className="mt-4 h-2 overflow-hidden rounded-full bg-surface-muted"
        >
          <div
            className="h-full rounded-full bg-success transition-[width] duration-500"
            style={{ width: `${share * 100}%` }}
          />
        </div>
        <ul className="mt-4 divide-y divide-line">
          {data.items.map((item) => (
            <li key={item.key}>
              {item.key === "email" && !item.done ? (
                <div className="py-3">
                  {confirming ? (
                    <div className="space-y-3">
                      <p className="text-sm font-semibold text-fg">Type the 6-digit code we emailed you</p>
                      <CodeInput
                        id="checklist-code"
                        value={code}
                        onChange={setCode}
                        onComplete={(v) => void confirm(v)}
                        invalid={!!problem}
                        disabled={busy}
                      />
                      {problem && (
                        <p role="alert" className="text-sm text-danger-fg">
                          {problem}
                        </p>
                      )}
                    </div>
                  ) : (
                    <Row item={item} onClick={startConfirming} />
                  )}
                </div>
              ) : (
                <Row item={item} />
              )}
            </li>
          ))}
        </ul>
        {next && next.key !== "email" && (
          <LinkButton href={next.href} className="mt-4 sm:hidden" fullWidth>
            {next.title}
          </LinkButton>
        )}
      </section>
    </ViewTransition>
  );
}

function Row({ item, onClick }: { item: ChecklistData["items"][number]; onClick?: () => void }) {
  const body = (
    <>
      <span
        aria-hidden
        className={cn(
          "grid size-6 shrink-0 place-items-center rounded-full border-2",
          item.done ? "border-success bg-success text-white" : "border-line-strong",
        )}
      >
        {item.done && <Check className="size-4" strokeWidth={3} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("block text-[15px] font-semibold", item.done ? "text-fg-muted line-through" : "text-fg")}>
          {item.title}
        </span>
        {!item.done && <span className="block text-sm text-fg-muted">{item.detail}</span>}
      </span>
      {!item.done && <ChevronRight className="size-5 shrink-0 text-fg-subtle" aria-hidden />}
    </>
  );
  const row = "flex min-h-14 w-full items-center gap-3 py-3 text-left";
  if (item.done)
    return (
      <div className={row}>
        {body}
        <span className="sr-only">Done</span>
      </div>
    );
  if (onClick)
    return (
      <button type="button" onClick={onClick} className={cn(row, "focus-ring rounded-lg")}>
        {body}
      </button>
    );
  return (
    <Link href={item.href} className={cn(row, "focus-ring rounded-lg")}>
      {body}
    </Link>
  );
}
