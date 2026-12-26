"use client";

import * as React from "react";

import { FormAlert } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { asProblem, authRequest } from "@/lib/auth/client";
import type { Checked } from "@/lib/wallets/checks";
import type { TreasuryView } from "@/lib/wallets/treasury";

import { STATUS, when } from "./helpers";

export function Waiting({
  view,
  money,
  onChecked,
}: {
  view: TreasuryView;
  money: (m: number) => string;
  onChecked: () => Promise<void>;
}) {
  const [busy, setBusy] = React.useState<string | null>(null);
  const [results, setResults] = React.useState<Checked[]>([]);
  const [problem, setProblem] = React.useState<string | null>(null);
  const check = async (key: string, body: Record<string, unknown>) => {
    setBusy(key);
    setProblem(null);
    try {
      const { checked } = await authRequest<{ checked: Checked[] }>("/api/treasury/check", "POST", body);
      setResults(checked);
      await onChecked();
    } catch (e) {
      setProblem(asProblem(e).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <section aria-label="Waiting for Paystack" className="space-y-4">
      {view.can.check && view.waiting.length > 0 && (
        <Button size="sm" variant="secondary" loading={busy === "all"} onClick={() => void check("all", {})}>
          Check all
        </Button>
      )}
      {problem && <FormAlert title={problem} />}
      {results.length > 0 && (
        <ul aria-label="What the check found" className="space-y-1 text-sm">
          {results.map((r) => (
            <li key={r.id}>
              <span className="num">{r.reference}</span>: {STATUS[r.status] ?? r.status}
            </li>
          ))}
        </ul>
      )}
      {view.waiting.length ? (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {view.waiting.map((w) => (
            <li key={`${w.kind}:${w.id}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="min-w-0">
                <span className="block font-semibold text-fg">{w.businessName || "A business"}</span>
                <span className="block text-xs text-fg-muted">
                  {w.about} · {when(w.createdAt)}
                </span>
              </span>
              <span className="flex items-center gap-2">
                <span className="num">{money(w.amountKobo)}</span>
                {view.can.check && (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Check ${w.reference}`}
                    loading={busy === w.id}
                    onClick={() => void check(w.id, { kind: w.kind, id: w.id })}
                  >
                    Check
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-fg-muted">Nothing is waiting for Paystack.</p>
      )}
    </section>
  );
}
