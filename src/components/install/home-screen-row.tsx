"use client";

import * as React from "react";
import { ChevronRight, Plus } from "lucide-react";

import { useInstallFlow } from "./install";
import { WHY } from "@/lib/install/steps";
import { cn } from "@/lib/utils";

/**
 * "Put Fowlex on your home screen" as one calm row (setup's done screen): on a phone or tablet that
 * hasn't added it, it opens the steps (or Android's own install box). Nothing anywhere else.
 */
export function HomeScreenRow({ className, style }: { className?: string; style?: React.CSSProperties }) {
  const flow = useInstallFlow();
  if (!flow.available) return flow.sheet;
  return (
    <>
      <button
        type="button"
        onClick={() => void flow.start()}
        style={style}
        className={cn(
          "ob-item ob-press focus-ring flex w-full items-center gap-3.5 rounded-2xl border border-line bg-surface p-3.5 text-left shadow-card transition-colors hover:border-line-strong",
          className,
        )}
      >
        <span className="relative shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element -- the app's own icon, as the home screen shows it */}
          <img src="/icons/icon-192.png" alt="" className="size-11 rounded-xl shadow-card" />
          <span
            aria-hidden
            className="absolute -bottom-1 -right-1 grid size-5 place-items-center rounded-full bg-brand-solid text-brand-ink ring-2 ring-surface"
          >
            <Plus className="size-3.5" strokeWidth={3} />
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-bold text-fg-heading">{flow.label}</span>
          <span className="block text-sm leading-5 text-fg-muted">{WHY}</span>
        </span>
        <ChevronRight className="size-5 shrink-0 text-fg-subtle" aria-hidden />
      </button>
      {flow.sheet}
    </>
  );
}
