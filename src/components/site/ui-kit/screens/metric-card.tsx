import { Tick } from "./tick";

/** One of the overview's figures, with its sparkline. */
export function MetricCard({ label, valueKobo, points }: { label: string; valueKobo: number; points: number[] }) {
  const max = Math.max(...points);
  const d = points
    .map(
      (p, i) =>
        `${i ? "L" : "M"}${(2 + (i * 196) / (points.length - 1)).toFixed(1)} ${(30 - (p / max) * 26).toFixed(1)}`,
    )
    .join(" ");
  return (
    <div className="vk-card vk-metric">
      <p className="vk-label">{label}</p>
      <p className="vk-big">
        <Tick value={valueKobo} format="naira" />
      </p>
      <svg viewBox="0 0 200 32">
        <path d={d} className="vk-line vk-line-income" data-draw />
      </svg>
    </div>
  );
}
