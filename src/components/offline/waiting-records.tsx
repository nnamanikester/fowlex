"use client";

import { OnThisPhone } from "./on-this-phone";
import { useOutbox } from "@/lib/offline/outbox";

/**
 * Records made on this phone with no signal, waiting to send (an invoice, a contract), listed above
 * the server's: what each is, that its number comes when it sends, and what waits behind it
 * (docs/offline.md, "Invoices, contracts and payments").
 */
export function WaitingRecords({
  url,
  noun,
  behind = () => [],
}: {
  /** Where they're added ("/api/invoices"). */
  url: string;
  /** "Invoice", "Contract": said as "Invoice (number when it sends)". */
  noun: string;
  /** What waits behind one, in a few words each ("Will be emailed to Mama Ngozi when you're online"). */
  behind?: (id: string) => string[];
}) {
  const { queued } = useOutbox();
  const waiting = queued.filter((q) => q.url === url && (q.method ?? "POST") === "POST");
  if (!waiting.length) return null;
  return (
    <section aria-label="On this phone" className="space-y-2">
      <h2 className="text-sm font-semibold text-fg">On this phone</h2>
      <ul className="grid gap-2 sm:grid-cols-2">
        {waiting.map((q) => {
          const id = typeof q.body.id === "string" ? q.body.id : q.requestId;
          return (
            <li
              key={q.requestId}
              className="space-y-1.5 rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 text-sm text-fg"
            >
              <p className="font-semibold">{noun} (number when it sends)</p>
              <p className="text-fg-muted">{q.label}</p>
              {behind(id).map((line) => (
                <p key={line} className="text-fg-muted">
                  {line}
                </p>
              ))}
              <OnThisPhone />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
