"use client";

import { History } from "lucide-react";

import { Button } from "@/components/ui/button";

import { type Change, FIELD_WORDS, day } from "./helpers";

/** A section's history: each change, who made it, when, why, and what changed. */
export function HistoryList({ history, onReload }: { history: Change[]; onReload?: () => void }) {
  return (
    <section aria-label="History" className="space-y-3 rounded-2xl border border-line bg-surface p-5 shadow-card">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-bold text-fg-heading">
          <History className="size-4" aria-hidden /> History
        </h2>
        {onReload && (
          <Button size="sm" variant="ghost" onClick={onReload}>
            Refresh
          </Button>
        )}
      </div>
      {history.length ? (
        <ol className="space-y-3">
          {history.map((h) => (
            <li key={h.id} className="border-l-2 border-line pl-3 text-sm">
              <p className="text-fg">
                <span className="font-semibold">{h.byName}</span>{" "}
                {h.turned
                  ? `turned ${h.fields.map((f) => `${FIELD_WORDS[f] ?? f} ${h.turned![f] ? "on" : "off"}`).join(", ")}`
                  : `changed ${h.fields.length ? h.fields.map((f) => FIELD_WORDS[f] ?? f).join(", ") : h.kind.replace(/_/g, " ")}`}
              </p>
              {h.reason && <p className="text-fg-muted">“{h.reason}”</p>}
              <p className="text-xs text-fg-subtle">{day(h.at)}</p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-fg-muted">Nothing changed here yet.</p>
      )}
    </section>
  );
}
