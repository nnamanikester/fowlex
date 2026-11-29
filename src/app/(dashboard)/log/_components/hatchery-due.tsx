import Link from "next/link";
import { Egg } from "lucide-react";

import { type HatcheryEvent, TASK_LABELS } from "@/lib/hatchery/rules";

/** Today's and tomorrow's work in the hatchery, above the daily log: so nobody misses a hatch. */
export function HatcheryDue({ events, today }: { events: HatcheryEvent[]; today: string }) {
  if (!events.length) return null;
  return (
    <aside
      aria-label="In the hatchery"
      className="mb-4 flex items-start gap-3 rounded-xl border border-info-line bg-info-subtle px-4 py-3 text-sm"
    >
      <Egg className="mt-0.5 size-4 shrink-0 text-info-fg" aria-hidden />
      <div className="min-w-0 space-y-1">
        <ul className="space-y-0.5">
          {events.map((e) => (
            <li key={`${e.settingId}${e.task}`} className="text-fg">
              <strong>{e.date === today ? "Today" : "Tomorrow"}:</strong> {TASK_LABELS[e.task].toLowerCase()} {e.number}
              , {e.eggs.toLocaleString("en-NG")} eggs in {e.incubatorName}
            </li>
          ))}
        </ul>
        <Link href="/hatchery" className="font-semibold text-info-fg underline-offset-4 hover:underline">
          Open the hatchery
        </Link>
      </div>
    </aside>
  );
}
