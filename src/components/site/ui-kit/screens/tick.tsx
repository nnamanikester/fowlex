import { formatTick, type TickFormat } from "@/lib/site/motion";

/** A number shown finished, that a section can count up to (`from`). */
export function Tick({ value, from = 0, format = "int" }: { value: number; from?: number; format?: TickFormat }) {
  return (
    <span data-tick data-from={from} data-to={value} data-format={format} className="vk-num">
      {formatTick(value, format)}
    </span>
  );
}
