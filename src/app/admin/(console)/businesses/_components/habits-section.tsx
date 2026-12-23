import * as React from "react";
import { NotebookPen, Users } from "lucide-react";

import { EmptyState } from "@/components/kit/empty-state";
import { Panel } from "@/components/kit/panel";
import { Badge } from "@/components/ui/badge";
import { type BusinessHabits, type FarmHabit, QUIET_DAYS } from "@/lib/admin/dashboard-keys";
import { counted } from "@/lib/words";

const short = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** How long a farm has gone without a log, in a word: a badge, or nothing when it's logging. */
export function quietBadge(farm: Pick<FarmHabit, "birds" | "lastLogged" | "quietDays">) {
  if (!farm.birds) return <Badge>No birds now</Badge>;
  if (farm.quietDays === null || farm.quietDays < 2) return null;
  const tone = farm.quietDays >= QUIET_DAYS ? "danger" : "warning";
  return (
    <Badge tone={tone} dot>
      {farm.lastLogged ? `No log for ${counted(farm.quietDays, "day")}` : "Never logged"}
    </Badge>
  );
}

/**
 * How often one business uses Fowlex (plan step 12.5): each farm's days logged in the last 7 and 28
 * days, the quietest first, and the days each owner opened Fowlex. For a call when a farm goes quiet.
 */
export function HabitsSection({ habits }: { habits: BusinessHabits }) {
  return (
    <Panel
      label="How often it uses Fowlex"
      title="How often it uses Fowlex"
      description={`The last 7 and 28 days, to ${short(habits.today)}. A farm with no log for ${QUIET_DAYS} days is worth a call.`}
      flush
    >
      {habits.farms.length ? (
        <ul className="divide-y divide-line" aria-label="Farms">
          {habits.farms.map((f) => (
            <li key={f.farmId} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
              <span className="min-w-0">
                <span className="block truncate font-semibold text-fg">{f.farmName}</span>
                <span className="block text-xs text-fg-subtle">
                  Logged <span className="num font-semibold text-fg">{f.week}/7</span> days ·{" "}
                  <span className="num">{f.month}/28</span>
                  {f.lastLogged && ` · last ${short(f.lastLogged)}`}
                </span>
              </span>
              {quietBadge(f)}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={<NotebookPen />} title="No farms yet" description="Its owner adds them in setup." />
      )}
      {habits.owners.length > 0 ? (
        <ul className="divide-y divide-line border-t border-line" aria-label="Owners">
          {habits.owners.map((o) => (
            <li key={o.accountId} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
              <span className="min-w-0">
                <span className="block truncate font-semibold text-fg">{o.name}</span>
                <span className="block text-xs text-fg-subtle">
                  Opened Fowlex <span className="num font-semibold text-fg">{o.week}</span> of the last 7 days ·{" "}
                  <span className="num">{o.month}</span> of 28
                </span>
              </span>
              <span className="shrink-0 text-xs text-fg-muted">
                {o.lastOpened ? `Last ${short(o.lastOpened)}` : "Not in 28 days"}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="border-t border-line">
          <EmptyState icon={<Users />} title="No owners" description="Nobody owns this business in Fowlex now." />
        </div>
      )}
    </Panel>
  );
}
