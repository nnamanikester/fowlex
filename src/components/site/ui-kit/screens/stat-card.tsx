import { type TickFormat } from "@/lib/site/motion";

import { Tick } from "./tick";

/** One of the overview's small figures: a label, its number and what changed. */
export function StatCard({
  label,
  value,
  from,
  format = "int",
  note,
}: {
  label: string;
  value: number;
  from?: number;
  format?: TickFormat;
  note?: string;
}) {
  return (
    <div className="vk-card vk-stat">
      <p className="vk-label">{label}</p>
      <p className="vk-stat-num">
        <Tick value={value} from={from} format={format} />
      </p>
      {note && <p className="vk-stat-note">{note}</p>}
    </div>
  );
}
