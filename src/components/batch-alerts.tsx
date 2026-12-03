import Link from "next/link";
import { Pill, Syringe, TriangleAlert } from "lucide-react";

import { Panel } from "@/components/kit";
import type { BatchAlert } from "@/lib/batches/alerts";
import { formatRange } from "@/lib/dates";
import { MATING } from "@/lib/batches/rules";
import { cn } from "@/lib/utils";

const day = (d: string) => formatRange({ from: d, to: d });

function Line({ a }: { a: BatchAlert }) {
  switch (a.kind) {
    case "vaccine-overdue":
      return (
        <>
          <strong>{a.subject}</strong> was due {day(a.date!)}.
        </>
      );
    case "vaccine-due":
      return (
        <>
          <strong>{a.subject}</strong> is due (day {a.day}).
        </>
      );
    case "withdrawal":
      return (
        <>
          Drug withdrawal: <strong>no birds sold for meat until after {day(a.date!)}</strong>.
        </>
      );
    case "cocks":
      return a.subject === "no cocks" ? (
        <>No cocks are left with the hens, so their eggs won&apos;t hatch.</>
      ) : (
        <>
          <strong>{a.subject}</strong> hens to a cock: fewer eggs will be fertile. Aim for 1 to {MATING.hensPerCock}.
        </>
      );
  }
}

const ICONS = { "vaccine-overdue": Syringe, "vaccine-due": Syringe, withdrawal: Pill, cocks: TriangleAlert };
const ACTIONS: Record<BatchAlert["kind"], string> = {
  "vaccine-overdue": "Record it",
  "vaccine-due": "Record it",
  withdrawal: "See why",
  cocks: "Open",
};

/** The five most urgent show; the rest open below them. */
const SHOWN = 5;

function Rows({ alerts, label }: { alerts: BatchAlert[]; label: string }) {
  return (
    <ul aria-label={label} className="divide-y divide-line">
      {alerts.map((a) => {
        const Icon = ICONS[a.kind];
        const urgent = a.kind === "vaccine-overdue";
        return (
          <li key={`${a.batchId}:${a.kind}:${a.subject}`} className="flex items-start gap-3 px-5 py-3 text-sm">
            <Icon className={cn("mt-0.5 size-4 shrink-0", urgent ? "text-danger-fg" : "text-warning-fg")} aria-hidden />
            <p className="min-w-0 flex-1 text-fg">
              <strong className="font-semibold">{a.code}</strong> <Line a={a} />
            </p>
            {/* Its own words: the batch's code is already on the line, and names the batch's card. */}
            <Link
              href={a.href}
              className="focus-ring shrink-0 rounded font-semibold text-brand-fg underline-offset-4 hover:underline"
            >
              {ACTIONS[a.kind]}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * What needs doing or knowing across the farm's batches (vaccines due, drug withdrawals, breeder
 * flocks short of cocks), each linking to where it's put right. Nothing shows when all is well.
 */
export function BatchAlerts({ alerts }: { alerts: BatchAlert[] }) {
  if (!alerts.length) return null;
  const batches = new Set(alerts.map((a) => a.batchId)).size;
  return (
    <Panel
      label="Batches that need attention"
      title="Batches that need attention"
      description={`${alerts.length} thing${alerts.length === 1 ? "" : "s"} across ${batches} batch${batches === 1 ? "" : "es"}`}
      className="border-warning-line"
      flush
    >
      <Rows alerts={alerts.slice(0, SHOWN)} label="Most urgent" />
      {alerts.length > SHOWN && (
        // The rest, a tap away: the most urgent stay in view without pushing the page down.
        <details className="group border-t border-line">
          <summary className="focus-ring cursor-pointer list-none px-5 py-2.5 text-sm font-semibold text-brand-fg hover:underline">
            <span className="group-open:hidden">{alerts.length - SHOWN} more</span>
            <span className="hidden group-open:inline">Show fewer</span>
          </summary>
          <Rows alerts={alerts.slice(SHOWN)} label="The rest" />
        </details>
      )}
    </Panel>
  );
}
