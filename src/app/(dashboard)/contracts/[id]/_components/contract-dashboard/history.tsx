"use client";

import { History } from "lucide-react";

import { Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import type { ChangeView, ContractView } from "@/lib/contracts/service";

import { ChangeLines } from "./change-lines";
import { day } from "./helpers";

/** Every change to its terms, newest first: who asked, what changed, who decided. */
export function History_({ changes, contract }: { changes: ChangeView[]; contract: ContractView }) {
  const decided = changes.filter((ch) => ch.status !== "pending");
  return (
    <Panel title="Changes to its terms" description="Every change, who asked and who approved it.">
      {decided.length ? (
        <ol className="space-y-5">
          {decided.map((ch) => (
            <li key={ch.id} className="space-y-2.5">
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <Badge tone={ch.status === "approved" ? "success" : "neutral"}>
                  {ch.status === "approved" ? "Approved" : "Turned down"}
                </Badge>
                <span className="text-fg-muted">
                  {ch.requestedBy === ch.decidedBy
                    ? `Changed by ${ch.requestedBy}`
                    : `Asked by ${ch.requestedBy}, ${ch.status === "approved" ? "approved" : "turned down"} by ${ch.decidedBy}`}{" "}
                  on {day(ch.decidedAt!.slice(0, 10))}
                </span>
              </p>
              <ChangeLines change={ch} contract={contract} />
              {(ch.reason || ch.decisionNote) && (
                <p className="text-sm text-fg-muted">
                  {ch.reason && `Why: ${ch.reason}. `}
                  {ch.decisionNote && `Answer: ${ch.decisionNote}`}
                </p>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="flex items-center gap-2 text-sm text-fg-muted">
          <History className="size-4" aria-hidden /> No changes since it was agreed.
        </p>
      )}
    </Panel>
  );
}
