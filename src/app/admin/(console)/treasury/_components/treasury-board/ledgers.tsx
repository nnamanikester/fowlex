"use client";

import { Panel } from "@/components/kit";
import type { TreasuryView } from "@/lib/wallets/treasury";

import { when } from "./helpers";

export function Ledgers({ view, money }: { view: TreasuryView; money: (m: number) => string }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Panel
        label="Paystack's ledger"
        title="Paystack's ledger"
        description="Its latest rows, as Paystack lists them."
        flush
      >
        <table className="w-full text-sm">
          <caption className="sr-only">{"Paystack's ledger"}</caption>
          <tbody className="divide-y divide-line">
            {view.paystackLedger.map((r) => (
              <tr key={r.id}>
                <td className="px-5 py-2 text-fg-muted">{when(r.at)}</td>
                <td className="px-2 py-2 text-fg">{r.reason}</td>
                <td className="num px-5 py-2 text-right">{money(r.differenceKobo)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!view.paystackLedger.length && <p className="px-5 py-4 text-sm text-fg-muted">Nothing to show.</p>}
      </Panel>
      <Panel
        label="Platform wallet's ledger"
        title="Platform wallet's ledger"
        description="Its latest lines. Every wallet's are on the Ledger tab."
        flush
      >
        <table className="w-full text-sm">
          <caption className="sr-only">{"Platform wallet's ledger"}</caption>
          <tbody className="divide-y divide-line">
            {view.platformLedger.map((l) => (
              <tr key={l.id}>
                <td className="px-5 py-2 text-fg-muted">{when(l.at)}</td>
                <td className="px-2 py-2 text-fg">
                  {l.purpose || l.category}
                  {l.status !== "success" && <span className="text-fg-muted"> · {l.status}</span>}
                </td>
                <td className="num px-5 py-2 text-right">
                  {l.direction === "credit"
                    ? money(l.amountKobo - l.chargeKobo)
                    : `−${money(l.amountKobo + l.chargeKobo)}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!view.platformLedger.length && <p className="px-5 py-4 text-sm text-fg-muted">No lines yet.</p>}
      </Panel>
    </div>
  );
}
