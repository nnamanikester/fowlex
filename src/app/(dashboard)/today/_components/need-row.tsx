"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { useFlows } from "@/components/flow/frame";
import type { Need } from "@/lib/today/service";

const ROW = "focus-ring flex w-full items-center gap-3 px-5 py-3 text-left font-medium text-fg hover:bg-surface-subtle";

/**
 * One thing that needs someone. When doing it is a flow (buying what's running low), it opens right
 * here through the flow host and comes back to Today; otherwise it's the screen where it's done.
 */
export function NeedRow({ need }: { need: Need }) {
  const flows = useFlows();
  const inner = (
    <>
      <span className="size-2 shrink-0 rounded-full bg-warning" aria-hidden />
      <span className="min-w-0 flex-1">{need.text}</span>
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
