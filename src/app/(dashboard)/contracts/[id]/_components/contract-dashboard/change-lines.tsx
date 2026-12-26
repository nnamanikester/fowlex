"use client";

import { ArrowRight } from "lucide-react";

import type { ChangeTerms, ChangeView, ContractView } from "@/lib/contracts/service";

import { TERM_NAMES, termText } from "./helpers";

export function ChangeLines({ change, contract }: { change: ChangeView; contract: ContractView }) {
  return (
    <ul className="space-y-2">
      {(Object.keys(change.after) as (keyof ChangeTerms)[]).map((k) => (
        <li key={k} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className="w-24 shrink-0 font-semibold text-fg">{TERM_NAMES[k]}</span>
          <span className="num text-fg-muted line-through decoration-fg-subtle">
            {termText(k, change.before, contract)}
          </span>
          <ArrowRight className="size-4 text-fg-subtle" aria-label="becomes" />
          <span className="num font-semibold text-fg-heading">{termText(k, change.after, contract)}</span>
        </li>
      ))}
    </ul>
  );
}
